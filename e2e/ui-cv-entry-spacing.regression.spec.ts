import { expect, test } from '@playwright/test';
import { build } from 'esbuild';

const markdown = `# Synthetic Candidate

## Proyectos propios

### Matchply - SaaS de optimización de CVs con IA (Proyecto Greenfield en Producción)
**2025 - Presente**

### Plugins WordPress
- Desarrollé plugins integrados con pasarelas de pago.

## Educación

### Desarrollo de Aplicaciones Web
Centro de Formación | 2022 - 2024
`;

let script: string;
let styles: string;

test.beforeAll(async () => {
  const { outputFiles } = await build({
    stdin: {
      contents: `
        import { createRoot } from 'react-dom/client';
        import ResumeSheet from './src/components/editor/ResumeSheet';
        import { LanguageProvider } from './src/lib/i18n/LanguageContext';

        createRoot(document.getElementById('root')).render(
          <LanguageProvider>
            <ResumeSheet cvId="fixture" content={${JSON.stringify(markdown)}} fontFamily="helvetica"
              pageMargin={36} scale={1} accentColor="#1a5f7a" zoom={100} pageBreaks={[]}
              onContentChange={() => {}} setSaveStatus={() => {}} />
          </LanguageProvider>
        );
      `,
      loader: 'tsx',
      resolveDir: process.cwd(),
    },
    bundle: true,
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' },
    loader: { '.ttf': 'dataurl' },
    outfile: 'sheet.js',
    write: false,
    plugins: [{
      name: 'stub-next-services',
      setup(plugin) {
        plugin.onResolve({ filter: /^(next\/(navigation|image)|@\/app\/dashboard\/actions)$/ }, ({ path }) => (
          { path, namespace: 'stub' }
        ));
        plugin.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({
          contents: `
            export default () => null;
            export const useRouter = () => ({});
            export const saveCvContent = async () => ({ success: true });
          `,
        }));
      },
    }],
  });
  script = outputFiles.find(({ path }) => path.endsWith('.js'))!.text;
  styles = outputFiles.find(({ path }) => path.endsWith('.css'))!.text;
});

test.beforeEach(async ({ page }) => {
  await page.setContent('<div id="root"></div>');
  await page.addStyleTag({ content: styles });
  await page.addScriptTag({ content: script });
  await expect(page.locator('.cv-sheet')).toHaveAttribute('data-cv-ready', 'true');
});

test('empty dates leave a single-page project heading and its details together', async ({ page }) => {
  const rows = page.locator('.cv-head');
  await expect(rows).toHaveCount(3);
  const geometry = await rows.evaluateAll((headers) => headers.slice(0, 2).map((header) => {
    const [title, date] = Array.from(header.children);
    return {
      lines: title.getBoundingClientRect().height / parseFloat(getComputedStyle(title).lineHeight),
      hiddenDateHeight: date.getBoundingClientRect().height,
      extraRowHeight: header.getBoundingClientRect().bottom - title.getBoundingClientRect().bottom,
    };
  }));
  expect(geometry.map(({ lines }) => Math.round(lines))).toEqual([2, 1]);
  expect(geometry.map(({ hiddenDateHeight }) => hiddenDateHeight)).toEqual([0, 0]);
  expect(geometry.map(({ extraRowHeight }) => extraRowHeight)).toEqual([0, 0]);
  await expect(page.locator('[data-page-gap], [data-page-break]')).toHaveCount(0);
  await expect(rows.nth(2).getByRole('textbox', { name: 'Fechas' })).toHaveText('2022 - 2024');
});

test('an empty date remains editable on hover and keyboard focus', async ({ page }) => {
  const row = page.locator('.cv-head').first();
  const date = row.getByRole('textbox', { name: 'Fechas' });
  await row.hover();
  await expect(date).toBeVisible();
  await page.mouse.move(0, 0);
  await expect(date).toBeHidden();
  await row.getByRole('textbox', { name: 'Puesto' }).focus();
  await page.keyboard.press('Tab');
  await expect(date).toBeFocused();
  await expect(date).toBeVisible();
});

test.describe('touch', () => {
  test.use({ hasTouch: true, isMobile: true });

  test('an empty date is directly editable without hover', async ({ page }) => {
    const date = page.locator('.cv-head').first().getByRole('textbox', { name: 'Fechas' });
    await expect(date).toBeVisible();
    await date.tap();
    await expect(date).toBeFocused();
  });
});
