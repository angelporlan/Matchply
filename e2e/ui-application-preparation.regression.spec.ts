import { test, expect } from '@playwright/test';
import { createHash, randomUUID } from 'node:crypto';
import pg from 'pg';
import { cv } from './full-flow-fixture';
import { MATCH_PROMPT_VERSION } from '../src/lib/matching/types';

test('a guest works through ranked jobs without the extension, reuses only confirmed answers and keeps the board light', async ({ context, page }) => {
  test.setTimeout(110_000);
  const target = new URL(process.env.INTEGRATION_TEST_DATABASE_URL!);
  expect(['localhost','127.0.0.1','[::1]']).toContain(target.hostname);
  expect(target.pathname).toContain('test');
  const db = new pg.Client({ connectionString: target.toString() });
  let userId: string | undefined;
  try {
    await db.connect();
    await context.request.get('/api/guest');
    const cookie = (await context.cookies()).find(c => c.name === 'matchply_guest')!;
    userId = (await db.query('select id from "user" where "guestTokenHash"=$1', [createHash('sha256').update(cookie.value).digest('hex')])).rows[0].id;
    await db.query('insert into cv ("userId",title,content,"isBase","isPrincipal") values ($1,$2,$3,true,true)',
      [userId,'Base',cv + '\n## Idiomas\nInglés B2']);
    const jobs = ['Marea', 'Viento', 'Bosque'].map((company, n) => ({
      id: randomUUID(), title: 'Frontend ' + company, company, score: [86, 93, 98][n],
      url: 'https://www.linkedin.com/jobs/view/50734681' + n + '/',
    }));
    for (let i = 0; i < jobs.length; i++) {
      const job = jobs[i];
      await db.query('insert into job_offer (id,"userId",title,company,url,status,"scoreOverall","matchInputHash","matchEvidence",description,"rawReport") ' +
        'values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)', [job.id,userId,job.title,job.company,job.url,
        i === 2 ? 'applied' : 'interested',job.score,job.id,JSON.stringify({ version: MATCH_PROMPT_VERSION, inputHash: job.id }),
        'HEAVY_DESCRIPTION_SENTINEL','HEAVY_REPORT_SENTINEL']);
    }
    await db.query('insert into ai_job ("userId",kind,status,payload,result) values ($1,$2,$3,$4,$5)', [
      userId,'discover_offers','completed','{}',JSON.stringify({ stage: 'completed', published: true,
        added: jobs.slice().reverse(), duplicates: 0, belowThreshold: 0, evaluationErrors: 0, found: 3 }),
    ]);
    const listing = await page.goto('/dashboard/applications');
    expect(await listing!.text()).not.toMatch(/HEAVY_REPORT_SENTINEL|HEAVY_DESCRIPTION_SENTINEL|## Experiencia Profesional|ana@example.test/);
    await page.getByRole('button', { name: 'Buscar ofertas', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Preparar por encaje' }).click();
    await expect(dialog).toContainText('Oferta 1 de 2');
    await expect(dialog).toContainText('Viento');
    await expect(dialog).toContainText('93%');
    const prepare = async (text: string) => {
      await dialog.getByRole('textbox', { name: 'Preguntas del formulario' }).fill(text);
      await dialog.getByRole('button', { name: 'Preparar respuestas', exact: true }).click();
      await expect(dialog).toContainText('B2');
    };
    await prepare('Nivel de inglés\nPlazo de preaviso\nSalario esperado');
    const answer = (name: RegExp) => dialog.getByRole('textbox', { name });
    await answer(/Plazo de preaviso/).fill('15 días naturales');
    await answer(/Salario esperado/).fill('34000 EUR');
    await expect(dialog.getByRole('checkbox', { name: 'Recordar para otras ofertas' }).first()).toBeChecked();
    await expect(dialog.getByRole('checkbox', { name: 'Recordar para otras ofertas' }).last()).not.toBeChecked();
    await dialog.getByRole('button', { name: 'Guardar y seguir' }).click();
    await expect(dialog).toContainText('Oferta 2 de 2');
    await expect(dialog).toContainText('Marea');
    await expect(dialog).toContainText('86%');
    await page.setViewportSize({ width: 320, height: 640 });
    await prepare('English level\nWhat is your notice period?\nSalario esperado');
    await expect(dialog).toContainText('15 días naturales');
    await expect(answer(/Salario esperado/)).toHaveValue('');
    await expect(dialog).not.toContainText('34000 EUR');
    await expect(dialog).toContainText('2 de 3 con respuesta');
    await expect(dialog.locator('section[data-matchply-question]').first()).toHaveAttribute('data-matchply-question', 'Salario esperado');
    await expect(answer(/Salario esperado/)).toBeInViewport();
    await expect(answer(/Salario esperado/)).toBeFocused();
    for (const width of [320,375,768,1024,1440]) {
      await page.setViewportSize({ width, height: width < 400 ? 640 : 900 });
      expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1 &&
        Array.from(el.querySelectorAll('footer,fieldset')).every(child => child.scrollWidth <= child.clientWidth + 1))).toBe(true);
    }
    await answer(/Salario esperado/).fill('36000 EUR');
    await page.keyboard.press('Escape');
    await dialog.getByRole('button', { name: 'Seguir editando' }).click();
    await expect(answer(/Salario esperado/)).toHaveValue('36000 EUR');
    await dialog.getByRole('button', { name: 'Guardar respuestas' }).click();
    await expect(dialog).toHaveAttribute('data-matchply-reviewed', jobs[0].id);
    await dialog.getByRole('button', { name: 'Terminar' }).click();
    await expect(dialog).toBeHidden();
    const again = await page.reload();
    expect(await again!.text()).not.toMatch(/34000 EUR|36000 EUR|15 días naturales|ana@example.test|HEAVY_REPORT_SENTINEL|HEAVY_DESCRIPTION_SENTINEL|## Experiencia Profesional/);
    await page.getByRole('checkbox', { name: 'Seleccionar Frontend Marea' }).check();
    await page.getByRole('checkbox', { name: 'Seleccionar Frontend Viento' }).check();
    await page.getByRole('button', { name: 'Preparar por encaje' }).click();
    await expect(dialog).toContainText('Viento');
    await expect(dialog).toContainText('34000 EUR');
    await dialog.getByRole('button', { name: 'Siguiente oferta' }).click();
    await expect(dialog).toContainText('36000 EUR');
    const counts = await db.query('select (select count(*)::int from application_form where "userId"=$1) as forms,' +
      '(select count(*)::int from application_answer where "userId"=$1) as memory,' +
      '(select count(*)::int from usage_operation where "userId"=$1) as credits,' +
      '(select count(*)::int from job_offer where "userId"=$1 and status=\'interested\') as interested', [userId]);
    expect(counts.rows[0]).toEqual({ forms: 2, memory: 1, credits: 0, interested: 2 });
  } finally {
    if (userId) await db.query('delete from "user" where id=$1 and "isGuest"=true',[userId]);
    await db.end();
  }
});
