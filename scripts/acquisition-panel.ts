import { execFileSync } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createGtmRun, finishGtmRun } from '../src/lib/gtm-runner';

async function main() {
  // Runs contain local customer references. Never publish them or inherit permissive defaults.
  process.umask(0o077);
  const command = process.argv.includes('--ciclo') ? 'ciclo' : 'informe';
  const output = execFileSync('python3', ['-m', 'scripts.acquisition', command], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
    maxBuffer: 8 * 1024 * 1024,
  });
  const result = JSON.parse(output) as Record<'summary' | 'panel' | 'opportunities' | 'registry', string>;
  const run = await createGtmRun({ botName: 'Captación T3', title: 'Solicitudes y distribución' });
  const runId = run.manifest.runId;
  try {
    for (const [file, contents] of Object.entries({
      'panel.md': result.panel,
      'registro.csv': result.registry,
      'oportunidades.md': result.opportunities,
    })) {
      await writeFile(join(run.outputDirectory, file), contents, { flag: 'wx', mode: 0o600 });
    }
    await finishGtmRun({ runId, status: 'completed', summary: result.summary });
    console.log(result.summary);
    console.log(run.outputDirectory);
  } catch (error) {
    await finishGtmRun({ runId, status: 'failed', summary: 'Informe incompleto. Regenerar el panel.' });
    throw error;
  }
}

main().catch(() => {
  console.error('Error al generar el panel. Comprueba el registro y los permisos del visor local.');
  process.exitCode = 1;
});
