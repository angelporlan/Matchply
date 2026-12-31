import { test, expect, type Locator } from '@playwright/test';
import { createHash, randomUUID } from 'node:crypto';
import pg from 'pg';
import { cv } from './full-flow-fixture';

async function paste(target: Locator, text: string) {
  await target.focus();
  return target.evaluate((field, value) => {
    const data = new DataTransfer();
    data.setData('text/plain', value);
    return !field.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  }, text);
}

test('a first-time guest checks the match before tailoring the resume', async ({ context, page }) => {
  const target = new URL(process.env.INTEGRATION_TEST_DATABASE_URL!);
  expect(['localhost','127.0.0.1','[::1]']).toContain(target.hostname);
  expect(target.pathname).toContain('test');
  const db = new pg.Client({ connectionString: target.toString() });
  let userId: string | undefined;
  try {
    await db.connect();
    await page.setViewportSize({ width: 375, height: 768 });
    await page.goto('/try');
    await page.getByRole('button', { name: '¿No tienes PDF? Pega el texto' }).click();
    const cookie = (await context.cookies()).find(c => c.name === 'matchply_guest')!;
    userId = (await db.query('select id from "user" where "guestTokenHash"=$1', [createHash('sha256').update(cookie.value).digest('hex')])).rows[0].id;
    await page.getByRole('textbox', { name: 'Tu CV', exact: true }).fill(cv);
    await page.getByRole('button', { name: 'Continuar al paso 2 (añadir oferta)' }).click();
    await expect(page.getByRole('button', { name: 'Buscar ofertas con mi CV' })).toBeVisible();
    await page.getByRole('button', { name: 'Pegar descripción manualmente' }).click();
    await page.getByRole('textbox', { name: 'Descripción y requisitos' }).fill(
      'Puesto: Backend Python\nEmpresa: Código Demo\nBuscamos a una persona con Python y PostgreSQL para desarrollar un producto web en remoto.');
    await expect(page.getByRole('button', { name: 'Adaptar mi CV', exact: true })).toBeVisible();
    const check = page.getByRole('button', { name: 'Ver mi encaje' });
    await expect(check).toBeEnabled();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const revalidatedActions: string[] = [];
    const onResponse = (response: import('@playwright/test').Response) => {
      if (response.request().method() !== 'POST' || !response.url().endsWith('/try')) return;
      const header = response.headers()['x-action-revalidated'];
      if (header && JSON.parse(header)[1] !== 0) revalidatedActions.push(header);
    };
    page.on('response', onResponse);
    try {
      await check.dblclick();
      await expect(page).toHaveURL(/\/dashboard\/applications\/offer\/[a-f0-9-]+\?matchJob=/);
      await expect(page.getByText('Analizando el encaje.', { exact: false })).toBeVisible();
    } finally {
      page.off('response', onResponse);
    }
    expect(revalidatedActions).toEqual([]);
    expect(await page.evaluate(() => sessionStorage.getItem('matchply_optimize_params'))).toBeNull();
    expect((await db.query('select "isBase","isPrincipal" from cv where "userId"=$1', [userId])).rows)
      .toEqual([{ isBase: true, isPrincipal: true }]);
    expect((await db.query('select title,company,status from job_offer where "userId"=$1', [userId])).rows)
      .toEqual([{ title: 'Backend Python', company: 'Código Demo', status: 'interested' }]);
    expect((await db.query('select kind from ai_job where "userId"=$1', [userId])).rows).toEqual([{ kind: 'match_batch' }]);
    expect((await db.query('select bucket from usage_operation where "userId"=$1', [userId])).rows).toEqual([{ bucket: 'matching' }]);
  } finally {
    await page.close();
    if (userId) await db.query('delete from "user" where id=$1 and "isGuest"=true',[userId]);
    await db.end();
  }
});

test('pasting a job redirects search to capture, keeps duplicates, and queues one match only on request', async ({ context, page }) => {
  test.setTimeout(100_000);
  const target = new URL(process.env.INTEGRATION_TEST_DATABASE_URL!);
  expect(['localhost','127.0.0.1','[::1]']).toContain(target.hostname);
  expect(target.pathname).toContain('test');
  const db = new pg.Client({ connectionString: target.toString() });
  let userId: string | undefined;
  const existing = randomUUID();
  const direct = 'https://empleo.example.test/desarrollo/frontend-2';
  const text = 'Puesto: Frontend React\nEmpresa: Cielo Demo\nBuscamos a una persona con React y TypeScript para desarrollar un producto web accesible en remoto.';
  try {
    await db.connect();
    await context.request.get('/api/guest');
    const cookie = (await context.cookies()).find(c => c.name === 'matchply_guest')!;
    userId = (await db.query('select id from "user" where "guestTokenHash"=$1', [createHash('sha256').update(cookie.value).digest('hex')])).rows[0].id;
    await db.query('insert into cv ("userId",title,content,"isBase","isPrincipal") values ($1,$2,$3,true,true)', [userId,'Base',cv]);
    await db.query('insert into job_offer (id,"userId",title,company,url,status) values ($1,$2,$3,$4,$5,$6)',
      [existing, userId, 'Demo role', 'Mar', 'https://www.linkedin.com/jobs/view/928467510/', 'applied']);
    const activity = async () => (await db.query('select (select count(*)::int from ai_job where "userId"=$1) as jobs,' +
      '(select count(*)::int from usage_operation where "userId"=$1) as credits,' +
      '(select count(*)::int from job_offer where "userId"=$1) as offers', [userId])).rows[0];
    let reads = 0;
    let searches = 0;
    page.on('request', request => {
      if (request.method() !== 'POST') return;
      if (request.url().endsWith('/api/ai/offers/import')) reads++;
      if (request.url().endsWith('/api/ai/offers/discover')) searches++;
    });
    await page.goto('/dashboard/applications');
    const dialog = page.getByRole('dialog');
    const quick = dialog.getByRole('button', { name: 'Guardar y ver encaje' });
    const filter = page.getByRole('searchbox', { name: 'Filtrar o pegar enlace' });
    const close = () => dialog.getByRole('button', { name: 'Cerrar', exact: true }).click();
    await page.getByRole('button', { name: 'Buscar ofertas', exact: true }).click();
    await expect(dialog.getByRole('button', { name: 'Añadir una oferta por enlace o texto' })).toBeVisible();
    const role = dialog.getByRole('textbox', { name: 'Puesto o palabras clave' });
    expect(await paste(role, 'Ingeniería de software')).toBe(false);
    expect(await paste(role, 'https://www.linkedin.com/jobs/search/?trk=' + 'x'.repeat(220) + '&currentJobId=928467510')).toBe(true);
    await expect(dialog.locator('#add-offer-url')).toHaveValue('https://www.linkedin.com/jobs/view/928467510/');
    expect(reads).toBe(0);
    await quick.click();
    await expect(dialog).toContainText('Ya tienes esta oferta');
    await expect(dialog.getByRole('link')).toHaveAttribute('href', '/dashboard/applications/offer/' + existing);
    await close();
    expect(await paste(filter, text)).toBe(true);
    await expect(dialog.locator('#add-offer-description')).toHaveValue(text);
    await expect(dialog.locator('#add-offer-title-input')).toHaveValue('Frontend React');
    await expect(dialog.locator('#add-offer-company')).toHaveValue('Cielo Demo');
    await close();
    await dialog.getByRole('button', { name: 'Descartar', exact: true }).click();
    await expect(filter).toHaveValue('');
    expect(reads).toBe(1);
    // The provider responses are synthetic. Database writes, ownership, usage and job resumption are real.
    await page.route('**/api/ai/offers/import', route => {
      const { url } = route.request().postDataJSON();
      if (url === direct + '/private') return route.fulfill({ status: 422, json: { code: 'OFFER_PORTAL_BLOCKED' } });
      return route.fulfill({ json: { offer: {
        url, jobTitle: 'Frontend React', company: url === direct ? 'Cielo Demo' : 'Empresa no identificada',
        jobDescription: text, platform: 'other', sourceMethod: 'direct', sources: [url],
      } } });
    });
    expect(await paste(filter, direct + '/private')).toBe(true);
    await quick.click();
    await expect(dialog.locator('#add-offer-description')).toBeFocused();
    await expect(dialog.locator('#add-offer-url')).toHaveValue(direct + '/private');
    await close();
    expect(await paste(filter, direct + '/unknown')).toBe(true);
    await quick.click();
    await expect(dialog.locator('#add-offer-company')).toHaveValue('');
    await close();
    await dialog.getByRole('button', { name: 'Descartar', exact: true }).click();
    expect(await paste(filter, direct)).toBe(true);
    await page.setViewportSize({ width: 320, height: 640 });
    await expect(quick).toBeInViewport();
    expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    expect(await activity()).toEqual({ jobs: 0, credits: 0, offers: 1 });
    await quick.click();
    await expect(page).toHaveURL(/\/dashboard\/applications\/offer\/[a-f0-9-]+\?matchJob=/);
    await expect(page.getByText('Analizando el encaje.', { exact: false })).toBeVisible();
    expect(searches).toBe(0);
    expect(reads).toBe(4);
    expect(await activity()).toEqual({ jobs: 1, credits: 1, offers: 2 });
    const saved = (await db.query('select id,title,company,url,status from job_offer where "userId"=$1 and id <> $2', [userId, existing])).rows[0];
    expect(saved).toMatchObject({ title: 'Frontend React', company: 'Cielo Demo', url: direct, status: 'interested' });
    const job = (await db.query('select kind,payload from ai_job where "userId"=$1', [userId])).rows[0];
    expect(job).toMatchObject({ kind: 'match_batch', payload: { offerIds: [saved.id], kind: 'deep' } });
    await page.goto('/dashboard/applications/offer/' + saved.id);
    await expect(page.getByText('Analizando el encaje.', { exact: false })).toBeVisible();
    expect(await activity()).toEqual({ jobs: 1, credits: 1, offers: 2 });
    expect((await db.query('select status from job_offer where id=$1', [existing])).rows[0].status).toBe('applied');
  } finally {
    await page.close();
    if (userId) await db.query('delete from "user" where id=$1 and "isGuest"=true',[userId]);
    await db.end();
  }
});
