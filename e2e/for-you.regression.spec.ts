import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { expect, test } from '@playwright/test';
import bcrypt from 'bcryptjs';
import pg from 'pg';
import { fixtureId, login } from './support';

const database = process.env.INTEGRATION_TEST_DATABASE_URL;
if (!database || !['localhost', '127.0.0.1', '[::1]'].includes(new URL(database).hostname)
  || !new URL(database).pathname.includes('test')) throw new Error('Isolated test database required');

for (const es of [true, false]) test('For you · opt in, rank, compare, save, tailor and follow up ' + (es ? 'ES' : 'EN'), async ({ page, context, baseURL }) => {
  const profile = randomUUID(), user = fixtureId(profile), search = randomUUID();
  const client = new pg.Client({ connectionString: database });
  const errors: string[] = [], requests: string[] = [];
  const worker = async (operation: string, id = '') => (await promisify(execFile)(process.execPath,
    ['--import', 'tsx', 'e2e/for-you-worker.ts', user, operation, id],
    { env: { ...process.env, DATABASE_URL: database }, timeout: 20_000 })).stdout;
  const evidence = async (name: string, fullPage = false) => {
    if (!process.env.FOR_YOU_SCREENSHOTS) return;
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    await page.screenshot({ animations: 'disabled', fullPage, path: join(process.env.FOR_YOU_SCREENSHOTS, name + '.png') });
  };
  const entry = '/dashboard/for-you';
  await client.connect();
  try {
    await client.query(`insert into "user" (id, name, email, "subscriptionStatus", "passwordHash", "careerProfile")
      values ($1,'Alex Demo',$2,'active',$3,$4)`, [user, `perf-${profile}@example.test`, bcrypt.hashSync('Performance-test-only-123', 4),
      { experienceYears: 4, preferredLocations: 'Murcia, Málaga', bio: 'PRIVATE_PROFILE' }]);
    await context.addCookies([{ name: 'lang', value: es ? 'es' : 'en', url: baseURL! }]);
    await page.addInitScript(theme => localStorage.setItem('theme', theme), es ? 'light' : 'dark');
    await page.emulateMedia({ colorScheme: es ? 'light' : 'dark', reducedMotion: 'reduce' });
    await page.setViewportSize({ width: es ? 1440 : 375, height: 900 });
    await context.route('**/*', route => {
      const current = new URL(route.request().url());
      return current.origin === baseURL || current.protocol === 'data:' ? route.continue() : route.abort();
    });
    await login(context, profile);
    page.on('pageerror', issue => errors.push(issue.message));
    page.on('console', message => { if (message.type() === 'error' && /hydrat|Minified React error #4/i.test(message.text())) errors.push(message.text()); });
    page.on('request', request => requests.push(request.url() + (request.postData() || '')));
    await page.goto(entry);
    await expect(page.getByRole('heading', { level: 1, name: es ? 'Para ti' : 'For you' })).toBeVisible();
    await expect(page.getByText(/Añade un CV base|Add a base resume/)).toBeVisible();
    await expect(page.getByText(/Al confirmar un envío|When you confirm/)).toBeVisible();
    if (es) await evidence('para-ti-inicio');
    const due = randomUUID();
    const base = await client.query('insert into cv ("userId",title,content,"isBase","isPrincipal") values ($1,$2,$3,true,true) returning id',
      [user, 'Base', '# PRIVATE_BASE\nTypeScript, React, Docker']);
    const download = await context.request.get('/api/pdf?cvId=' + base.rows[0].id + '&download=true');
    expect(download.ok()).toBe(true);
    const pdf = download.headers()['x-matchply-export-id'];
    expect(pdf).toBeTruthy();
    expect((await download.body()).subarray(0, 5).toString()).toBe('%PDF-');
    await client.query(`insert into job_offer (id,"userId",title,company,status,source,"nextFollowupDate") values
      ($1,$2,'Frontend Engineer','Estudio Solar','applied','linkedin_extension',now() - interval '1 day')`, [due, user]);
    await client.query(`insert into application_event ("userId","offerId","exportId","commandId","inputHash",kind)
      values ($1,$2,$3,$4,'test','sent')`, [user, due, pdf, randomUUID()]);
    const pin = await context.request.post('/api/offers/radar', { data: {
      action: 'pin', id: search, name: 'Frontend · España', criteria: { role: 'Frontend', country: 'ES' },
    } });
    expect(pin.ok()).toBeTruthy();
    await page.reload();
    await page.getByRole('button', { name: /Ajustar filtros|Adjust filters/ }).click();
    await page.getByRole('combobox', { name: /Máximo de inglés|Highest acceptable/ }).selectOption('b2');
    await page.getByRole('button', { name: /Guardar filtros|Save filters/ }).click();
    await expect(page.getByText(/Filtros guardados|Filters saved/)).toBeVisible();
    if (es) await evidence('para-ti-filtros');
    await page.getByRole('button', { name: /Ajustar filtros|Adjust filters/ }).click();
    await page.getByRole('button', { name: /Activar Frontend|Enable Frontend/ }).click();
    await expect(page.getByRole('button', { name: /Pausar Frontend|Pause Frontend/ })).toBeVisible();
    await expect(page.getByText(/Pendiente de inicio|Waiting to start/)).toBeVisible();
    await worker('daily');
    // Cover the automatic update in one locale and reopening the page in the other.
    if (!es) await page.goto(entry);
    await expect(page.getByText(/Próxima revisión desde|Next check from/)).toBeVisible({ timeout: 30_000 });
    await page.evaluate(() => window.scrollTo(0, 0));
    const stats = page.getByRole('navigation', { name: /Resumen personal|Personal summary/ });
    const jobs = page.getByRole('article');
    await expect(jobs).toHaveCount(5);
    await expect(stats.getByRole('link')).toHaveCount(4);
    for (const [index, value] of Array.from([5, 2, 3, 1].entries())) await expect(stats.getByRole('link').nth(index)).toContainText(String(value));
    await expect(jobs.first()).toContainText('Limonero Labs');
    await expect(jobs.first()).toContainText('100%');
    await expect(jobs.first()).toContainText(es ? '3/3 en CV' : '3/3 on resume');
    await expect(jobs.filter({ hasText: 'Papel Studio' })).toContainText(es ? '3/4 en CV' : '3/4 on resume');
    await expect(jobs.first().getByRole('link', { name: /original/i })).toHaveAttribute('href', 'https://jobs.example.test/' + user + '/0');
    await expect(page.locator('aside').getByText('Kubernetes', { exact: true })).toBeVisible();
    await expect(page.locator('aside').getByText('AWS', { exact: true })).toBeVisible();
    const exportLink = page.getByRole('link', { name: /\.pdf/i });
    await expect(exportLink).toHaveAttribute('href', '/api/cv/exports/' + pdf);
    const linked = await context.request.get((await exportLink.getAttribute('href'))!);
    expect(linked.ok()).toBe(true);
    expect(await linked.body()).toEqual(await download.body());
    await expect(page.getByRole('link', { name: /Estudio Solar/ })).toHaveAttribute('href', '/dashboard/applications/offer/' + due);
    expect(await page.content()).not.toMatch(/PRIVATE_BASE|PRIVATE_PROFILE|Expired job|English school|Analista Java|Senior Engineer/);
    expect(await page.locator('html').evaluate(node => node.classList.contains('dark'))).toBe(!es);
    await evidence(es ? 'para-ti-es' : 'for-you-en', es);
    for (const width of [320, 375, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy();
      if (width === 375 && es) await evidence('para-ti-movil');
      if (width === 320) {
        await expect(page.getByRole('button', { name: /Algo falló|Did something go wrong/ })).toHaveCSS('position', 'static');
        await stats.getByRole('link').last().click();
        await expect(page.getByRole('link', { name: /Estudio Solar/ })).toBeInViewport();
        await page.evaluate(() => window.scrollTo(0, 0));
      }
    }
    await stats.getByRole('link').nth(1).click();
    await expect(jobs).toHaveCount(2);
    await page.getByRole('link', { name: /Ver todas|Show all/ }).click();
    await expect(jobs).toHaveCount(5);
    await page.route('**/api/offers/radar', async route => {
      const req = route.request();
      if (req.method() !== 'POST' || req.postDataJSON().action !== 'preview') return route.continue();
      // The local handler calls the real preview service with only employer IO stubbed.
      // Pool diagnostics may also write JSON lines to stdout on slower CI workers.
      const output = await worker('preview', req.postDataJSON().id);
      const payload = output.match(/^RADAR_PREVIEW (.+)$/m);
      if (!payload) throw new Error('Missing radar preview from test worker');
      await route.fulfill({ json: JSON.parse(payload[1]) });
    });
    await jobs.first().getByRole('button', { name: /Ver con mi CV|View with resume/ }).click();
    const modal = page.getByRole('dialog');
    await expect(modal).toContainText('TypeScript');
    await page.keyboard.press('Escape');
    await expect(modal).toHaveCount(0);
    await jobs.nth(0).getByRole('checkbox').check();
    await jobs.nth(1).getByRole('checkbox').check();
    await page.getByRole('button', { name: /Comparar 2 ofertas|Compare 2 jobs/ }).click();
    await expect(modal).toContainText('TypeScript');
    await expect(modal).not.toContainText('PRIVATE_BASE');
    if (es) await evidence('para-ti-comparacion');
    await page.keyboard.press('Escape');
    await expect(modal).toHaveCount(0);
    await page.getByRole('button', { name: /Cancelar|Cancel/ }).click();
    await page.getByRole('button', { name: /Pausar Frontend|Pause Frontend/ }).click();
    await expect(page.getByRole('button', { name: /Activar Frontend|Enable Frontend/ })).toBeVisible();
    await expect(stats.getByRole('link').first()).toContainText('0');
    const save = page.waitForResponse(response => response.url().endsWith('/api/offers/radar') &&
      response.request().method() === 'POST' && response.request().postDataJSON().action === 'save');
    await jobs.first().getByRole('button', { name: es ? /^Guardar$/ : /Save and tailor resume/ }).click();
    const job = await (await save).json();
    expect(job.status).toBe('queued');
    await worker('save', job.id);
    if (es) {
      await expect(jobs.first().getByRole('link', { name: 'Abrir ficha' })).toBeVisible();
      await jobs.first().getByRole('link', { name: 'Adaptar CV' }).click();
    }
    await expect(page).toHaveURL(/\/dashboard\/applications\/offer\/[^?]+\?continue=1/);
    await expect(page.getByRole('button', { name: /Continuar adaptación|Continue tailoring/ })).toBeVisible();
    expect(requests.join('\n')).not.toMatch(/PRIVATE_BASE|PRIVATE_PROFILE|\/api\/ai\/|\/api\/email/);
    expect(errors).toEqual([]);
    const recorded = await client.query(`select status from job_offer where "userId"=$1 and source='offer_radar'`, [user]);
    expect(recorded.rows).toEqual([{ status: 'interested' }]);
    expect((await client.query(`select 1 from ai_job where "userId"=$1 and (kind!='offer_radar' or "resolvedAiConfig" is not null)`, [user])).rowCount).toBe(0);
  } finally {
    await client.query('delete from "user" where id=$1', [user]);
    await client.end();
  }
});
