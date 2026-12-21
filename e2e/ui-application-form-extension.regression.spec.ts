import { test, expect, chromium } from '@playwright/test';
import { createHash, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync, writeFileSync, cpSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';
import { cv } from './full-flow-fixture';

const portal = 'https://www.linkedin.com/jobs/view/928467510/';
const posting = 'Buscamos a una persona con React, TypeScript y PostgreSQL para desarrollar un producto web accesible en remoto.';
const postingHtml = `<!doctype html><html lang="es"><meta charset="utf-8"><title>Frontend React | Cielo Demo | LinkedIn</title><body>
<main><div class="job-details-jobs-unified-top-card__company-name">Cielo Demo</div>
<h1 class="job-details-jobs-unified-top-card__job-title">Frontend React</h1>
<div id="job-details">${posting}</div>
<a href="https://www.linkedin.com/in/recruiter">Do not copy contacts</a>
<input type="email" value="never-copy@example.test"></main></body></html>`;
const html = `<!doctype html><html lang="es"><meta charset="utf-8"><title>Test</title><body>
<form id="application">
<label>Correo electrónico *<input type="email" name="email"></label>
<label>Nombre completo<input name="name" value="No cambiar"></label>
<label>Plazo de preaviso<input name="notice"></label>
<label>Nivel de inglés<select name="english"><option value="">Elige</option><option value="intermediate">B2</option><option value="advanced">C1</option></select></label>
<label>Comentario<textarea name="comment"></textarea></label>
<div style="display:none"><label>Dirección privada<input name="private"></label></div>
<label>Documento<input readonly name="doc"></label>
<label>Número de teléfono<input name="phone" form="other"></label>
<label>Importe mínimo<input type="number" name="min" min="10" max="25"></label>
<label>Acepto las condiciones<input name="consent" type="checkbox"></label>
<button type="submit">Enviar</button>
</form>
<script>document.forms[0].addEventListener('submit', event => {event.preventDefault();document.body.dataset.submitted = 'yes';});</script>
<form id="other"><label>Contraseña<input type="password" name="password"></label></form>
<form><label>Lista de correo<input type="email" name="subscription"></label></form>
</body></html>`;

test('unpaired popup moves only labels into the open job, reviews choices, fills empty fields and never submits', async ({ baseURL }) => {
  test.setTimeout(110_000);
  const target = new URL(process.env.INTEGRATION_TEST_DATABASE_URL!);
  expect(['localhost','127.0.0.1','[::1]']).toContain(target.hostname);
  expect(target.pathname).toContain('test');
  const origin = new URL(baseURL!);
  origin.hostname = 'localhost';
  const client = new pg.Client({ connectionString: target.toString() });
  const dir = mkdtempSync(join(tmpdir(), 'matchply-form-'));
  const extension = join(dir, 'extension');
  let userId: string | undefined;
  let browser: Awaited<ReturnType<typeof chromium.launchPersistentContext>> | undefined;
  try {
    await client.connect();
    execFileSync(process.execPath, ['scripts/package-chrome-extension.mjs', '--dev']);
    cpSync('build/chrome-extension/dev', extension, { recursive: true });
    for (const file of ['manifest.json','popup.js','background.js']) {
      const filePath = join(extension, file);
      writeFileSync(filePath, readFileSync(filePath, 'utf8').replaceAll('http://localhost:3000', origin.origin));
    }
    browser = await chromium.launchPersistentContext(join(dir, 'chrome-profile'), {
      channel: 'chromium', headless: true, baseURL: origin.origin, locale: 'es-ES',
      args: ['--disable-extensions-except=' + extension, '--load-extension=' + extension],
    });
    const worker = browser.serviceWorkers()[0] || await browser.waitForEvent('serviceworker', { timeout: 15_000 });
    const extensionUrl = new URL(worker.url()).host;
    // Intercept the whole simulated portal. No employer, job board or AI provider receives requests.
    await browser.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin === origin.origin || url.protocol === 'chrome-extension:') return route.continue();
      if (url.hostname === 'www.linkedin.com' && route.request().isNavigationRequest()) {
        return route.fulfill({ contentType: 'text/html; charset=utf-8', body: url.pathname.includes('928467511') ? postingHtml : html });
      }
      return route.abort();
    });
    await browser.request.get('/api/guest');
    const cookie = (await browser.cookies()).find(c => c.name === 'matchply_guest');
    expect(cookie).toBeTruthy();
    userId = (await client.query('select id from "user" where "guestTokenHash"=$1', [createHash('sha256').update(cookie!.value).digest('hex')])).rows[0].id;
    const id = randomUUID();
    await client.query('insert into job_offer (id,"userId",title,company,url) values ($1,$2,$3,$4,$5)', [id, userId, 'Demo role', 'Fixture', portal]);
    await client.query('insert into cv ("userId",title,content,"isBase","isPrincipal") values ($1,$2,$3,true,true)', [userId,'Base',cv + '\n## Idiomas\nInglés B2']);
    const app = await browser.newPage();
    await app.goto('/dashboard/applications/offer/' + id);
    await expect(app.getByRole('button', { name: 'Preparar respuestas' })).toBeVisible();
    const popup = await browser.newPage();
    await popup.goto('chrome-extension://' + extensionUrl + '/popup.html');
    await expect(popup.locator('#pairingCard')).toBeVisible();
    const job = await browser.newPage();
    await job.goto(portal);
    const open = async () => {
      await job.bringToFront();
      await popup.evaluate(async origin => {
        await (globalThis as any).prepareMatchplyFormPanel(origin, true);
      }, origin.origin);
    };
    const press = async (selector: string) => {
      await expect(popup.locator(selector)).toBeVisible();
      await popup.locator(selector).evaluate((element: HTMLButtonElement) => element.click());
    };
    await open();
    await expect(popup.locator('#formRead')).toHaveText('Preparar preguntas en Matchply');
    await expect(popup.locator('#pairingCodeInput')).toBeHidden();
    await press('#formRead');
    const dialog = app.getByRole('dialog');
    await expect(dialog).toContainText('ana@example.test');
    await expect(dialog).toContainText('B2');
    await expect(dialog).not.toContainText(/Dirección privada|Contraseña|Acepto|No cambiar|Lista de correo|Número de teléfono/);
    await dialog.getByRole('textbox', { name: /Plazo de preaviso/ }).fill('15 días');
    await dialog.getByRole('textbox', { name: /Comentario/ }).fill('Prueba local');
    await dialog.getByRole('textbox', { name: /Importe mínimo/ }).fill('100');
    await dialog.getByRole('button', { name: 'Guardar respuestas' }).click();
    await expect(dialog).toHaveAttribute('data-matchply-reviewed', id);
    await open();
    await expect(popup.locator('#formRead')).toHaveText('Revisar campos');
    await press('#formRead');
    await expect(popup.locator('#formChoices')).toContainText('15 días');
    await popup.locator('#formChoices label').filter({ hasText: 'Comentario' }).locator('input').evaluate((element: HTMLInputElement) => element.click());
    await press('#formFill');
    await expect(popup.locator('#formHint')).toContainText('Campos rellenados: 3.');
    await expect(job.locator('[name=notice]')).toHaveValue('15 días');
    await expect(job.locator('[name=email]')).toHaveValue('ana@example.test');
    await expect(job.locator('[name=english]')).toHaveValue('intermediate');
    await expect(job.locator('[name=name]')).toHaveValue('No cambiar');
    for (const name of ['private','comment','password','doc','min','phone','subscription']) await expect(job.locator('[name=' + name + ']')).toHaveValue('');
    await expect(job.locator('[name=consent]')).not.toBeChecked();
    await expect(job.locator('body')).not.toHaveAttribute('data-submitted','yes');
    // No implicit stale writes if another tab changes the form or the user already typed a value.
    await job.reload();
    await open();
    await press('#formRead');
    await expect(popup.locator('#formChoices')).toContainText('15 días');
    await job.locator('[name=notice]').fill('No sobrescribir');
    await job.locator('[name=comment]').evaluate(field => field.setAttribute('hidden', ''));
    await press('#formFill');
    await expect(popup.locator('#formHint')).toContainText('Campos rellenados: 2.');
    await expect(job.locator('[name=notice]')).toHaveValue('No sobrescribir');
    await expect(job.locator('[name=comment]')).toHaveValue('');
    // The popup has an old review while someone deletes the remembered answer elsewhere.
    await job.reload();
    await open();
    await press('#formRead');
    await expect(popup.locator('#formChoices')).toContainText('15 días');
    const forgotten = await client.query('delete from application_answer where "userId"=$1 and answer=$2', [userId, '15 días']);
    expect(forgotten.rowCount).toBe(1);
    await press('#formFill');
    await expect(popup.locator('#formHint')).toContainText('No se pudo completar');
    await expect(job.locator('[name=notice]')).toHaveValue('');
    await expect(job.locator('[name=email]')).toHaveValue('');
    await expect(dialog.getByRole('alert')).toContainText('Los datos han cambiado');
    await app.reload();
    await app.getByRole('button', { name: 'Preparar respuestas' }).click();
    await expect(dialog).toHaveAttribute('data-matchply-reviewed', id);
    await expect(dialog.getByRole('textbox', { name: /Plazo de preaviso/ })).toHaveValue('');
    await job.reload();
    await open();
    await press('#formRead');
    await expect(popup.locator('#formChoices')).toContainText('ana@example.test');
    await dialog.getByRole('textbox', { name: /Plazo de preaviso/ }).fill('Sin confirmar');
    await job.bringToFront();
    await press('#formFill');
    await expect(popup.locator('#formHint')).toContainText('No se pudo completar');
    await expect(job.locator('[name=notice]')).toHaveValue('');
    await expect(job.locator('[name=email]')).toHaveValue('');
    // On the board, the popup must be bound to the open preparation step only.
    await app.goto('/dashboard/applications');
    await app.getByRole('checkbox', { name: 'Seleccionar Demo role' }).check();
    await app.getByRole('button', { name: 'Preparar respuestas' }).click({ timeout: 10_000 });
    await expect(dialog).toHaveAttribute('data-matchply-reviewed', id);
    await open();
    await press('#formRead');
    await expect(popup.locator('#formChoices')).toContainText('ana@example.test');
    await dialog.getByRole('button', { name: 'Terminar' }).click();
    await expect(dialog).toBeHidden();
    await job.bringToFront();
    await press('#formFill');
    await expect(popup.locator('#formHint')).toContainText('No se pudo completar');
    await expect(job.locator('[name=email]')).toHaveValue('');
    await open();
    await expect(popup.locator('#formPanel')).toBeHidden();
    await job.goto(portal.replace('928467510','928467511'));
    await open();
    await expect(popup.locator('#reviewDraft')).toBeVisible();
    await expect(popup.locator('#pairingCodeInput')).toBeHidden();
    const newTab = browser.waitForEvent('page', { timeout: 10_000 });
    await press('#reviewDraft');
    const review = await newTab;
    await expect(review.locator('#add-offer-title-input')).toHaveValue('Frontend React', { timeout: 22_000 });
    await expect(review.locator('#add-offer-company')).toHaveValue('Cielo Demo');
    await expect(review.locator('#add-offer-description')).toHaveValue(posting);
    await expect(review.locator('#add-offer-url')).toHaveValue(portal.replace('928467510','928467511'));
    expect(review.url()).toBe(origin.origin + '/dashboard/applications');
    expect(await review.content()).not.toMatch(/Do not copy contacts|never-copy@example.test/);
    expect((await client.query('select id from job_offer where "userId"=$1', [userId])).rows).toEqual([{ id }]);
    expect((await client.query('select id from ai_job where "userId"=$1', [userId])).rowCount).toBe(0);
    await review.close();
    await job.goto(portal);
    await app.goto('/dashboard/applications/offer/' + id);
    await app.getByRole('button', { name: 'Preparar respuestas' }).click();
    await expect(dialog).toHaveAttribute('data-matchply-reviewed', id);
    await open();
    await press('#formRead');
    await expect(popup.locator('#formChoices')).toContainText('ana@example.test');
    await browser.clearCookies();
    await browser.request.get('/api/guest');
    const switched = (await browser.cookies()).find(c => c.name === 'matchply_guest')!;
    expect(switched.value).not.toEqual(cookie!.value);
    try {
      await press('#formFill');
      await expect(popup.locator('#formHint')).toContainText('No se pudo completar');
      await expect(job.locator('[name=email]')).toHaveValue('');
    } finally {
      await client.query('delete from "user" where "guestTokenHash"=$1 and "isGuest"=true',
        [createHash('sha256').update(switched.value).digest('hex')]);
    }
    await job.goto(portal.replace('928467510','928467511'));
    await open();
    await expect(popup.locator('#formPanel')).toBeHidden();
    await expect(popup.locator('#pairingCodeInput')).toBeHidden();
    await browser.clearCookies();
    const firstVisit = browser.waitForEvent('page', { timeout: 10_000 });
    await press('#reviewDraft');
    const trial = await firstVisit;
    try {
      await expect(trial.getByText('Ya tienes la oferta de LinkedIn.', { exact: false })).toBeVisible({ timeout: 22_000 });
      await trial.getByRole('button', { name: '¿No tienes PDF? Pega el texto' }).click();
      await trial.getByRole('textbox', { name: 'Tu CV', exact: true }).fill(cv);
      await trial.getByRole('button', { name: 'Continuar al paso 2 (añadir oferta)' }).click();
      await expect(trial.getByRole('button', { name: 'Ver mi encaje' })).toBeEnabled();
      await expect(trial.getByRole('textbox', { name: 'Enlace a la oferta' })).toHaveValue(portal.replace('928467510','928467511'));
      expect(await trial.content()).not.toMatch(/Do not copy contacts|never-copy@example.test/);
      expect(await popup.evaluate(() => (globalThis as any).chrome.storage.local.get(null))).toEqual({});
    } finally {
      const guest = (await browser.cookies()).find(c => c.name === 'matchply_guest');
      if (guest) await client.query('delete from "user" where "guestTokenHash"=$1 and "isGuest"=true',
        [createHash('sha256').update(guest.value).digest('hex')]);
    }
  } finally {
    await browser?.close();
    if (userId) await client.query('delete from "user" where id=$1 and "isGuest"=true',[userId]);
    await client.end();
    rmSync(dir, { recursive: true, force: true });
  }
});
