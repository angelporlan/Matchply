import { test, expect, type Page } from '@playwright/test';
import { captureFunnel, login } from './support';
import mail from '../src/lib/acquisition-mail.json';

const jobA = 'Puesto: OfertaPrivadaUno\nEmpresa: EquipoA\nResolverás incidencias en Zendesk, reproducirás errores y explicarás la resolución al cliente. Se valora el manejo de SQL.';
const jobB = 'Puesto: OfertaPrivadaDos\nEmpresa: EquipoB\nInvestigarás incidencias en distintos navegadores y documentarás pruebas de regresión. Buscamos experiencia con Playwright.';
const cv = '# CV de ejemplo privado\n\n## Perfil Profesional\nTrabajo en soporte, SQL y pruebas de regresión.';

async function fillComparison(page: Page) {
  await page.locator('#job-a').fill(jobA);
  await page.locator('#job-b').fill(jobB);
  await page.locator('#job-terms').fill('SQL, incidencias, Playwright, InvisiblePrivateTerm');
  await page.getByRole('button', { name: /Comparar requisitos|Compare requirements/ }).click();
  await expect(page.locator('#job-result')).toBeFocused();
  await expect(page.getByText('InvisiblePrivateTerm', { exact: false }).last()).toBeVisible();
  await page.getByRole('checkbox', { name: 'SQL', exact: true }).check();
  await expect(page.getByRole('status').filter({ hasText: /A 1 · B 0/ })).toBeVisible();
  await page.getByRole('radio', { name: /Oferta B|Job B/ }).check();
}

for (const [locale, width] of [['es', 320], ['en', 1440]] as const) {
  test(`comparison stays private until explicit transfer · ${locale} at ${width}px`, async ({ page, context }) => {
    const es = locale === 'es';
    const events = await captureFunnel(page);
    const outgoing: string[] = [];
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => outgoing.push(request.url() + (request.postData() || '')));
    await page.setViewportSize({ width, height: 900 });
    if (es) await page.addInitScript(() => localStorage.setItem('theme', 'dark'));
    const path = es ? '/comparar-ofertas' : '/compare-jobs';
    const response = await page.goto(path + '?via=workshop&email=private@example.org');
    expect(response?.status()).toBe(200);
    await expect(page.locator('html')).toHaveAttribute('lang', locale);
    await expect(page.locator('link[rel=canonical]')).toHaveAttribute('href', new RegExp(path + '$'));
    await expect(page.locator('link[rel=alternate][hreflang=en]')).toHaveAttribute('href', /\/compare-jobs$/);
    const email = new URL(await page.locator('main a[href^="mailto:"]').getAttribute('href') || '');
    expect(email.pathname).toBe(mail.to);
    expect(email.searchParams.get('body')).toBe(mail[locale].body);
    expect(email.searchParams.get('subject')).toBe(mail[locale].subject);
    await page.getByRole('button', { name: /Ver un ejemplo|See an example/ }).click();
    await expect(page.locator('#job-result')).toContainText('QA');
    await expect(page.getByRole('radio')).toHaveCount(0);
    await page.getByRole('button', { name: /Comparar mis ofertas|Compare my jobs/ }).click();
    await page.getByRole('button', { name: /Comparar requisitos|Compare requirements/ }).click();
    await expect(page.locator('form').getByRole('alert')).toContainText('80');
    await fillComparison(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: test.info().outputPath(`comparison-${locale}-${width}.png`), fullPage: true });
    expect((await context.cookies()).find(c => c.name === 'matchply_guest')).toBeUndefined();
    expect(JSON.stringify(outgoing)).not.toMatch(/OfertaPrivada|InvisiblePrivateTerm|EquipoA|EquipoB/);
    expect(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]))).not.toMatch(/OfertaPrivada|InvisiblePrivateTerm/);
    expect(outgoing.every(value => !value.includes('/api/ai/'))).toBe(true);
    const remember = page.getByRole('checkbox', { name: /Conservar también|Keep the second/ });
    await expect(remember).not.toBeChecked();
    await remember.check();
    await page.getByRole('button', { name: /Preparar mi CV|Prepare my resume/ }).click();
    await expect(page).toHaveURL(new RegExp(`/try\\?via=workshop&capture=compare-${locale}$`));
    await expect(page.getByText(/Oferta elegida|Job selected/)).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', locale);
    await expect(page.getByText(/OfertaPrivadaDos/)).toBeVisible();
    expect(await page.evaluate(() => sessionStorage.getItem('matchply:comparison:selection'))).toBeNull();
    expect(JSON.stringify(outgoing)).not.toMatch(/OfertaPrivada|InvisiblePrivateTerm/);
    await expect.poll(() => events.some(event => event.name === 'via_workshop_trial_started')).toBe(true);
    for (const stage of ['comparison_demo', 'comparison_completed', 'comparison_selected', 'trial_started']) {
      expect(events.filter(event => event.name === `via_workshop_${stage}`)).toHaveLength(1);
    }
    expect(JSON.stringify(events)).not.toMatch(/private@|OfertaPrivada|InvisiblePrivateTerm|EquipoA|EquipoB/);
    if (es) {
      await page.getByRole('button', { name: '¿No tienes PDF? Pega el texto' }).click();
      await page.locator('#trial-cv-text').fill(cv);
      await page.getByRole('button', { name: 'Revisar la oferta', exact: true }).click();
      const offer = page.getByRole('textbox', { name: 'Descripción y requisitos', exact: true });
      await expect(offer).toHaveValue(jobB);
      await offer.fill(jobB + ' Revisión manual.');
      await expect(offer).toHaveValue(jobB + ' Revisión manual.');
      await expect(page.getByRole('button', { name: 'Adaptar mi CV', exact: true })).toBeEnabled();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    } else {
      await page.getByRole('button', { name: 'Remove selection' }).click();
      await expect(page.getByText(/OfertaPrivadaDos/)).toHaveCount(0);
    }
    expect(errors).toEqual([]);
  });
}

test('existing account receives an editable offer on the board without saving or starting AI', async ({ context, page }) => {
  await login(context, 'small');
  const sent: string[] = [];
  page.on('request', request => { if (request.method() === 'POST') sent.push(request.postData() || ''); });
  await page.goto('/comparar-ofertas');
  await fillComparison(page);
  await expect(page.getByRole('checkbox', { name: /Conservar también/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Revisar la oferta', exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard\/applications$/);
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('textarea').first()).toHaveValue(jobB);
  expect(JSON.stringify(sent)).not.toMatch(/OfertaPrivada|InvisiblePrivateTerm/);
  expect(await page.evaluate(() => sessionStorage.getItem('matchply:comparison:selection'))).toBeNull();
});
