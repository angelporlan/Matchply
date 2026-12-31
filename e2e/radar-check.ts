import { expect, test } from '@playwright/test';
import { createHash, randomUUID } from 'node:crypto';
import pg from 'pg';
import bcrypt from 'bcryptjs';
import { MATCH_PROMPT_VERSION, type MatchEvidenceSnapshot } from '../src/lib/matching/types';
import { fixtureId, login } from './support';

const database = process.env.INTEGRATION_TEST_DATABASE_URL;
if (!database || !['localhost', '127.0.0.1', '[::1]'].includes(new URL(database).hostname)
  || !new URL(database).pathname.includes('test')) throw new Error('Isolated test database required');

// Each flow has its own synthetic accounts. Sharing performance logins across
// the whole suite used up their authentication rate limit on repeat runs.
async function seedCandidate(client: pg.Client, profile: string) {
  await client.query(`insert into "user" (id, email, "subscriptionStatus", "passwordHash")
    values ($1,$2,'active',$3)`, [fixtureId(profile), `perf-${profile}@example.test`, bcrypt.hashSync('Performance-test-only-123', 4)]);
}

const scores = { tech_stack: 80, experience_fit: 80, work_mode: 80, salary_fit: 80, career_alignment: 80 };
const evidence: MatchEvidenceSnapshot = {
  version: MATCH_PROMPT_VERSION, inputHash: 'snapshot', sourceHash: 'source', score: 60, baseScore: 80, baseBreakdown: scores,
  scoreBreakdown: { ...scores, tech_stack: 50 }, candidateComplete: true, offerComplete: true,
  adjustments: [{ code: 'core_skill_gap', requirementIds: ['db'], reason: 'Missing required data tool',
    dimension: 'tech_stack', dimensionCap: 50, overallCap: 60 }],
  requirements: [{ id: 'dev', name: 'Python', kind: 'skill', importance: 'required', core: true, status: 'met',
    offerEvidence: { sourceId: 'job', quote: 'Write Python pipelines' },
    candidateEvidence: [{ sourceId: 'cv', quote: 'Python pipeline project' }], alternatives: [] },
    { id: 'db', name: 'DuckDB', kind: 'skill', importance: 'required', core: true, status: 'missing',
      offerEvidence: { sourceId: 'job', quote: 'DuckDB required' }, candidateEvidence: [], alternatives: [] }],
};

for (const es of [true, false]) test('employer directory, saved filters, comparison and private link extraction ' + (es ? 'ES' : 'EN'), async ({ page, context, baseURL }) => {
  const client = new pg.Client({ connectionString: database });
  const profile = randomUUID();
  const owner = fixtureId(profile);
  const jobId = randomUUID();
  const ids = [randomUUID(), randomUUID(), randomUUID()];
  const name = 'Directory check ' + jobId.slice(0, 8);
  const sent: string[] = [];
  await client.connect();
  try {
    await seedCandidate(client, profile);
    await client.query('insert into cv ("userId", title, content, "isBase", "isPrincipal") values ($1,$2,$3,true,true)',
      [owner, 'Synthetic base', '# PRIVATE_BASE_SENTINEL\n\nKubernetes, TypeScript, PostgreSQL, AutoCAD']);
    await client.query(`insert into ai_job (id, "userId", kind, status, payload, result)
      values ($1,$2,'offer_radar','completed',$3,$4)`, [jobId, owner, { action: 'search', requestId: randomUUID(), criteria: { role: 'Engineer', useMap: true } },
      { action: 'search', stage: 'completed', done: 1, total: 1, results: ids.length, found: ids.length }]);
    await client.query(`insert into ai_job ("userId", kind, status, payload, result, "createdAt")
      select $1, 'offer_radar', 'completed', $2, $3, now() - interval '1 day' from generate_series(1,12)`,
      [owner, { action: 'import', requestId: randomUUID(), links: [] }, { action: 'import', stage: 'completed', results: 0 }]);
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i];
      const card = { title: 'Engineer ' + i, company: 'Company ' + i, url: 'https://jobs.example.test/' + id,
        location: 'Madrid', countries: ['ES'], workplace: 'hybrid', contract: 'full_time', provider: 'HTML', source: 'direct',
        salary: (45 + i) + ' 000 EUR / año', annualMaxEur: (45 + i) * 1000,
        closingDate: i === 1 ? new Date(Date.now() + 86_400_000).toISOString().slice(0, 10) : null };
      await client.query('insert into radar_item (id, "userId", identity, signature, card) values ($1,$2,$3,$3,$4)', [id, owner, card.url, card]);
      if (i !== 0) await client.query(`update radar_item set "checkedAt"=now(), "checkStatus"='active', "checkReason"='api',
        "publicSkills"=$1 where id=$2`, [i === 1 ? ['PostgreSQL', 'Kubernetes'] : ['TypeScript'], id]);
      await client.query('insert into radar_result ("seriesId", "itemId", position, fresh, repost, origin) values ($1,$2,$3,true,false,$4)',
        [jobId, id, i + 1, ['direct', 'map', 'both'][i]]);
    }
    await context.route('**/__analytics-test.js', route => route.fulfill({ contentType: 'application/javascript', body: '/* synthetic */' }));
    await context.addCookies([{ name: 'lang', value: es ? 'es' : 'en', url: baseURL! }]);
    await login(context, profile);
    await page.setViewportSize({ width: es ? 1440 : 375, height: 900 });
    await page.emulateMedia({ colorScheme: es ? 'light' : 'dark', reducedMotion: 'reduce' });
    page.on('request', request => sent.push(request.url() + (request.postData() || '')));
    let resume!: () => void;
    const ready = new Promise<void>(resolve => { resume = resolve; });
    const historyRequest = page.waitForRequest('**/api/offers/radar');
    await page.route('**/api/offers/radar', async route => {
      await ready;
      await route.continue();
    }, { times: 1 });
    await page.goto('/dashboard/discover');
    const historyNav = page.getByRole('navigation', { name: /Páginas del historial|Search history pages/ });
    await historyRequest;
    await expect(historyNav.getByRole('button', { name: /Siguiente|Next/ })).toBeDisabled();
    resume();
    await historyNav.getByRole('button', { name: /Siguiente|Next/ }).click();
    await expect(historyNav.getByRole('status')).toContainText('2');
    await expect(historyNav.getByRole('button', { name: /Siguiente|Next/ })).toBeDisabled();
    await historyNav.getByRole('button', { name: /Anterior|Previous/ }).click();
    await expect(historyNav.getByRole('status')).toContainText('1');
    const country = page.locator('input[name="country"]');
    await country.fill('es');
    await expect(country).toHaveValue('ES');
    await expect(page.locator('#radar-country-hint')).toContainText(/portales adicionales|extra job boards/);
    await page.locator('summary').filter({ hasText: /Añadir empresas|Add employers/ }).click();
    const directory = page.locator('summary').filter({ hasText: /Ver fuentes directas|View default direct/ });
    await directory.click();
    await expect(page.getByText(/Cisco · Roche/)).toBeVisible();
    await country.fill('PT');
    await expect(page.getByText(/Cisco · Roche/)).toHaveCount(0);
    await country.fill('');
    await directory.click();
    await page.getByRole('searchbox', { name: /Buscar empresa en el directorio|Find an employer in the directory/ }).fill('Vercel');
    await page.getByRole('button', { name: /^(Añadir|Add) · Vercel · / }).first().click();
    await page.getByRole('button', { name: /Buscar solo en las empresas añadidas|Limit search to added employers/ }).click();
    const defaults = page.getByRole('checkbox', { name: /fuentes directas|direct sources/ });
    await expect(defaults).not.toBeChecked();
    await page.getByRole('button', { name: /Guardar búsqueda|Save search/ }).click();
    await page.getByRole('textbox', { name: /Nombre de la búsqueda|Search name/ }).fill(name);
    await page.getByRole('group', { name: /Filtros de ofertas|Job filters/ }).getByRole('button', { name: /^Guardar$|^Save$/ }).click();
    const pinned = page.getByRole('button', { name, exact: true });
    await expect(pinned).toBeVisible();
    await page.getByRole('button', { name: /Restablecer|Reset/ }).click();
    await expect(defaults).toBeChecked();
    await pinned.click();
    await expect(defaults).not.toBeChecked();
    await expect(page.getByRole('checkbox', { name: /career-ops Map/ })).not.toBeChecked();
    await page.getByRole('button', { name: /Quitar fuente 1|Remove source 1/ }).click();
    await page.getByRole('button', { name: /Quitar de guardadas Directory check|Unpin Directory check/ }).click();
    await expect(pinned).not.toBeVisible();
    const view = page.getByRole('combobox', { name: /^(Vista|View)$/ });
    const sort = page.getByRole('combobox', { name: /Ordenar por|Sort by/ });
    const titles = page.getByRole('heading', { name: /^Engineer \d/ });
    await view.selectOption('closing');
    await expect(titles).toHaveCount(1);
    await expect(titles.first()).toContainText('Engineer 1');
    await expect(sort).toHaveValue('closing');
    await view.selectOption('available');
    await expect(titles).toHaveCount(3);
    await sort.selectOption('salary');
    await expect(titles.first()).toContainText('Engineer 2');
    await expect(page.getByText(/máximo anual publicado|highest annual amount/)).toBeVisible();
    await sort.selectOption('skills');
    await expect(titles.first()).toContainText('Engineer 1');
    await expect(titles).toHaveCount(3);
    await expect(page.getByText(/Comparadas 2 de 3|Compared 2 of 3/)).toBeVisible();
    await expect(page.getByText('PostgreSQL · Kubernetes')).toBeVisible();
    await expect(page.locator('body')).not.toContainText('PRIVATE_BASE_SENTINEL');
    await expect(page.locator('body')).not.toContainText('AutoCAD');
    await sort.selectOption('position');
    await expect(titles.first()).toContainText('Engineer 0');
    const sources = page.getByRole('group', { name: /Origen en esta búsqueda|Source in this search/ });
    await sources.getByRole('button', { name: /Ambas vías|Both sources/ }).click();
    await expect(titles).toHaveCount(1);
    await expect(titles.first()).toContainText('Engineer 2');
    await sources.getByRole('button', { name: /Todos los orígenes|All sources/ }).click();
    await expect(titles).toHaveCount(3);
    const inspected: string[] = [];
    // Real HTML, data, auth and saved searches. Only external posting reads are synthetic.
    await page.route('**/api/offers/radar', async route => {
      const req = route.request();
      if (req.method() !== 'POST' || req.postDataJSON().action !== 'preview') return route.continue();
      const { id } = req.postDataJSON();
      inspected.push(id);
      if (id === ids[1]) return route.fulfill({ status: 503, json: { code: 'RADAR_UNAVAILABLE' } });
      if (id === ids[0]) return route.fulfill({ json: { check: { status: 'expired', reason: 'closed', checkedAt: new Date().toISOString() } } });
      return route.fulfill({ json: { check: { status: 'active', reason: 'api', checkedAt: new Date().toISOString() },
        description: 'Job', keywords: { hasBase: true, shared: ['TypeScript', 'Node.js'], other: ['DuckDB'] },
        languages: ['English required'], workAuthorization: ['Applicants must have the right to work in Spain.'] } });
    });
    await page.getByRole('checkbox', { name: /Toda la página|This page/ }).check();
    const compare = page.getByRole('button', { name: /Comparar 2 o 3|Compare 2 or 3/ });
    await compare.focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: /Comparar ofertas|Compare jobs/ });
    await expect(dialog.getByRole('article')).toHaveCount(3);
    const top = dialog.getByRole('article').first();
    await expect(top).toContainText('Company 2');
    await expect(top).toContainText('TypeScript · Node.js');
    await expect(top).toContainText('Applicants must have the right to work in Spain.');
    await expect(dialog.getByRole('alert')).toHaveCount(1);
    await expect(dialog.getByRole('button', { name: /Guardar en Interesado|Save to Interested/ })).toHaveCount(1);
    expect(inspected.sort()).toEqual([...ids].sort());
    for (const width of [320, 375, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 860 });
      expect(await dialog.getByRole('region').evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
    }
    await page.keyboard.press('Escape');
    await expect(dialog).not.toBeVisible();
    await expect(compare).toBeFocused();
    await expect(page.getByRole('button', { name: /^Guardar \(2\)|^Save \(2\)/ })).toBeVisible();
    await page.getByRole('button', { name: /Importar enlaces|Import links/ }).click();
    await page.locator('summary').filter({ hasText: /Pegar una alerta|Paste a LinkedIn alert/ }).click();
    const field = page.getByRole('textbox', { name: /Texto de la alerta|Alert text/ });
    await field.fill('PRIVATE_ALERT_SENTINEL@example.test https://www.linkedin.com/comm/jobs/view/123456789?trk=PRIVATE_TRACKER');
    await page.getByRole('button', { name: /Extraer enlaces|Extract links/ }).click();
    await expect(field).toHaveValue('');
    await expect(page.getByRole('textbox', { name: /Enlaces públicos|Public job URLs/ })).toHaveValue('https://www.linkedin.com/jobs/view/123456789/');
    expect(sent.join('\n')).not.toMatch(/PRIVATE_ALERT_SENTINEL|PRIVATE_TRACKER|jobs\/view\/123456789|"action":"(?:save|import)"/);
    const external = Array.from({ length: 201 }, (_, n) => 'https://jobs.example.test/private-batch-' + n);
    await page.locator('input[type="file"][accept*=".json"]').setInputFiles({
      name: 'scan.json', mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ version: 'careerops.scan.receipt@1', added_urls: external, email: 'PRIVATE_RECEIPT' })),
    });
    const batch = page.getByRole('combobox', { name: /Lote de enlaces|Link batch/ });
    const urls = page.getByRole('textbox', { name: /Enlaces públicos|Public job URLs/ });
    await expect(batch).toHaveValue('0');
    await expect(urls).toHaveValue(external.slice(0, 100).join('\n'));
    await batch.selectOption('2');
    await expect(urls).toHaveValue(external[200]);
    await page.getByRole('button', { name: /^Buscar$|^Search$/ }).click();
    await page.getByRole('button', { name: /Importar enlaces|Import links/ }).click();
    await expect(batch).toHaveValue('2');
    expect(sent.join('\n')).not.toMatch(/PRIVATE_RECEIPT|private-batch-/);
    let submitted: string[] = [];
    await page.route('**/api/offers/radar', async route => {
      const request = route.request();
      if (request.method() !== 'POST' || request.postDataJSON().action !== 'import') return route.fallback();
      submitted = request.postDataJSON().links;
      return route.fulfill({ json: { id: jobId, status: 'completed', progress: { action: 'import', stage: 'completed', done: 1, total: 1 } } });
    });
    await page.getByRole('button', { name: /Comprobar enlaces|Check links/ }).click();
    await expect(page.getByText(/1 de 3 lotes comprobados|1 of 3 batches checked/)).toBeVisible();
    expect(submitted).toEqual([external[200]]);
    expect(sent.join('\n')).not.toMatch(/PRIVATE_RECEIPT|private-batch-0\b/);
    await page.getByRole('button', { name: /Siguiente lote pendiente|Next unchecked batch/ }).click();
    await expect(batch).toHaveValue('0');
  } finally {
    await client.query('delete from "user" where id=$1', [owner]);
    await client.end();
  }
});

for (const es of [true, false]) test('application preparation, verified download and outcomes ' + (es ? 'ES' : 'EN'), async ({ page, context, browser, baseURL }) => {
  test.setTimeout(110_000);
  const client = new pg.Client({ connectionString: database });
  const offerId = randomUUID();
  const archived = randomUUID();
  const letter = 'Estimado equipo de selección,\n\nMe gustaría unirme al equipo de investigación de Málaga.\n\nÁngela Pérez';
  const story = 'PRIVATE_INTERVIEW_SENTINEL · Preparé un inventario de datos.';
  const profile = randomUUID(), outsider = randomUUID();
  const owner = fixtureId(profile);
  const other = await browser.newContext({ baseURL });
  await client.connect();
  try {
    await seedCandidate(client, profile);
    await seedCandidate(client, outsider);
    await client.query('insert into job_offer (id, "userId", title, company, status, url, "interviewQuestions", "matchEvidence", "matchInputHash", "scoreOverall", "matchEvaluatedAt") values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,now())',
      [offerId, owner, 'Data Engineer', 'Demo', 'interview', 'https://jobs.example.com/' + offerId,
        JSON.stringify([{ question: '¿Cómo mejoraste un proceso?', tip: 'Usa ejemplos verificables.' }]), evidence, evidence.inputHash, evidence.score]);
    await client.query('insert into job_offer (id, "userId", title, company, status, "interviewPractice") values ($1,$2,$3,$4,$5,$6)',
      [archived, owner, 'Analyst', 'Source Team', 'archived:applied', { revision: 1, stories: [
        { question: 'Archived process', situation: 'Initial context', task: '', action: 'ARCHIVED_NOTE_SENTINEL', result: '', reflection: '' },
      ] }]);
    await context.route('**/__analytics-test.js', route => route.fulfill({ contentType: 'application/javascript', body: '/* synthetic */' }));
    await context.addCookies([{ name: 'lang', value: es ? 'es' : 'en', url: baseURL! }]);
    await page.emulateMedia({ colorScheme: es ? 'light' : 'dark', reducedMotion: 'reduce' });
    await login(context, profile);
    await page.setViewportSize({ width: es ? 1440 : 375, height: 900 });
    const details = '/dashboard/applications/offer/' + offerId;
    const opened = await page.goto(details + '#match');
    expect(await opened!.text()).not.toContain('ARCHIVED_NOTE_SENTINEL');
    const analysis = page.getByRole('region', { name: /Desglose del encaje|Match breakdown/ });
    await expect(analysis.getByText(/Peso 30 %|Weight 30 %/)).toBeVisible();
    await expect(analysis.getByText(/Límite global 60|Overall cap 60/)).toBeVisible();
    await expect(analysis.getByText(/Python pipeline project/)).toBeVisible();
    await analysis.getByRole('checkbox', { name: /Solo obligatorios pendientes|Only unresolved requirements/ }).check();
    await expect(analysis.getByText(/Python pipeline project/)).not.toBeVisible();
    await expect(analysis.getByText(/DuckDB required/)).toBeVisible();
    const tab = page.getByRole('button', { name: /Contacto y entrevista|Outreach and interview/ });
    await tab.click();
    const letterBox = page.getByRole('textbox', { name: /^Carta de presentación$|^Cover letter$/ });
    const action = page.getByRole('textbox', { name: /^Tu acción$|^Your action$/ });
    const save = page.getByRole('button', { name: /Guardar preparación|Save preparation/ });
    const pdf = page.getByRole('button', { name: /Descargar carta PDF|Download letter PDF/ });
    await expect(pdf).toBeDisabled();
    await letterBox.fill(letter);
    await action.fill('Unsaved draft');
    await page.getByRole('button', { name: /Reutilizar una respuesta|Reuse an answer/ }).click();
    await page.getByText('Archived process', { exact: true }).click();
    const reuse = page.getByRole('button', { name: /Usar esta respuesta|Use this answer/ });
    page.once('dialog', dialog => dialog.dismiss());
    await reuse.click();
    await expect(action).toHaveValue('Unsaved draft');
    page.once('dialog', dialog => dialog.accept());
    await reuse.click();
    await expect(action).toHaveValue('ARCHIVED_NOTE_SENTINEL');
    await action.fill(story);
    await page.getByRole('button', { name: /^Oferta$|^Job details$/ }).click();
    await tab.click();
    await expect(action).toHaveValue(story);
    await save.click();
    await expect(page.getByText(/Preparación guardada|Preparation saved/)).toBeVisible();
    await page.reload(); await tab.click();
    await expect(action).toHaveValue(story);
    await expect(letterBox).toHaveValue(letter);
    const download = page.waitForEvent('download');
    await pdf.click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(/\.pdf$/);
    expect(await file.failure()).toBeNull();
    const url = '/api/offers/letter?' + new URLSearchParams({ offerId, version: createHash('sha256').update(offerId + '\n' + letter).digest('hex') });
    const response = await context.request.get(url);
    expect(response.status()).toBe(200);
    expect(response.headers()['x-pdf-pages']).toBe('1');
    expect(response.headers()['cache-control']).toContain('no-store');
    expect((await response.body()).subarray(0, 5).toString()).toBe('%PDF-');
    await login(other, outsider);
    expect((await other.request.get(url)).status()).toBe(404);
    await client.query('update job_offer set "coverLetter"=$1 where id=$2', ['Other saved version', offerId]);
    expect((await context.request.get(url)).status()).toBe(409);
    await letterBox.fill('An unsaved version');
    await save.click();
    await expect(page.getByRole('alert').filter({ hasText: /datos han cambiado|data changed/i })).toBeVisible();
    await expect(letterBox).toHaveValue('An unsaved version');
    const stored = await client.query('select "coverLetter", "interviewPractice" from job_offer where id=$1', [offerId]);
    expect(stored.rows[0].coverLetter).toBe('Other saved version');
    expect(stored.rows[0].interviewPractice.stories[0].action).toBe(story);
    expect(stored.rows[0].interviewPractice.stories[0].question).toBe('¿Cómo mejoraste un proceso?');
    expect(stored.rows[0].interviewPractice.stories[0].situation).toBe('Initial context');
    const original = await client.query('select "interviewPractice" from job_offer where id=$1', [archived]);
    expect(original.rows[0].interviewPractice.stories[0].action).toBe('ARCHIVED_NOTE_SENTINEL');
    page.once('dialog', dialog => dialog.accept());
    await page.getByRole('button', { name: /^Descartar$|^Discard$/ }).click();
    for (const path of ['/dashboard/applications', '/dashboard/discover', '/dashboard/applications/insights?days=30']) {
      const result = await page.goto(path);
      expect(result?.status()).toBe(200);
      expect(await result!.text()).not.toMatch(/ARCHIVED_NOTE_SENTINEL|PRIVATE_INTERVIEW_SENTINEL|Other saved version|HEAVY_DESCRIPTION_SENTINEL|HEAVY_REPORT_SENTINEL|## Experiencia Profesional/);
      if (path.includes('insights')) {
        await expect(page.getByRole('heading', { name: /Resultados de candidaturas|Application outcomes/ })).toBeVisible();
        await page.getByRole('button', { name: /Portal|ATS/ }).click();
        await page.getByRole('button', { name: /^Encaje$|^Match score$/ }).click();
        await expect(page.getByText('40–69', { exact: false }).first()).toBeVisible();
        await expect(page.getByText(/Sin evaluación vigente|No current score/)).toBeVisible();
        await expect(page.locator(`a[href="${details}#match"]`)).toBeVisible();
      }
      if (path !== '/dashboard/applications') {
        for (const width of [320, 375, 768, 1024, 1440]) {
          await page.setViewportSize({ width, height: 850 });
          expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
        }
      }
    }
  } finally {
    await other.close();
    await client.query('delete from "user" where id in ($1,$2)', [owner, fixtureId(outsider)]);
    await client.end();
  }
});
