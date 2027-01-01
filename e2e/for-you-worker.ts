/** Drive one real local worker attempt with public-site IO replaced by deterministic ES/EN postings. */
import { eq } from 'drizzle-orm';
import type { Inspection } from '@/lib/offer-radar/liveness';
import { posting } from '@/lib/offer-radar/posting';

const listings = [
  ['Frontend Developer', 'Limonero Labs', 'Murcia', 'TypeScript, React, Docker. English B2. Minimum 2 years of experience.'],
  ['Desarrollador/a web', 'Norte Digital', 'Bilbao', 'TypeScript y React. 3 años de experiencia.'],
  ['Product Engineer', 'Papel Studio', 'Málaga', 'React, TypeScript, Docker, Kubernetes.'],
  ['Software Engineer', 'Delta Sur', 'Sevilla', 'TypeScript, React, Kubernetes, AWS.'],
  ['Full Stack Engineer', 'Onda', 'Madrid', 'TypeScript, Docker, PostgreSQL, AWS.'],
  ['Analista Java', 'Archivo', 'Cádiz', 'Java, Spring Boot y Docker.'],
  ['Developer', 'English school', 'Madrid', 'React. Fluent English required.'],
  ['Senior Engineer', 'Prueba', 'Valencia', 'React. Mínimo 8 años de experiencia.'],
  ['Expired job', 'Prueba', 'Alicante', 'React.'],
];
const description = 'Colabora con el equipo de producto para crear aplicaciones accesibles y mejorar la experiencia de los clientes.';
async function main() {
  const [userId, operation, id] = process.argv.slice(2);
  const target = new URL(process.env.DATABASE_URL!);
  if (!['localhost', '127.0.0.1', '[::1]'].includes(target.hostname) || !target.pathname.includes('test') ||
    !/^[a-f0-9-]{36}$/.test(userId)) throw new Error('Isolated test user required');
  const { db, pool } = await import('@/db');
  const { users } = await import('@/db/schema');
  try {
    const [account] = await db.select({ email: users.email }).from(users).where(eq(users.id, userId));
    if (!account?.email.endsWith('@example.test')) throw new Error('Synthetic account required');
    const { enqueueDueSearch } = await import('@/lib/offer-radar/schedule');
    const { claimAiJobById } = await import('@/lib/ai-jobs/queue');
    const { processRadar } = await import('@/lib/offer-radar/worker');
    const { previewResult } = await import('@/lib/offer-radar/preview');
    const items = listings.map(([title, company, location], i) => posting({
      title, company, location, provider: 'Test', workplace: i % 2 ? 'remote' : 'hybrid',
      publishedAt: new Date(Date.now() - (i + 1) * 7 * 3600000).toISOString(),
      url: `https://jobs.example.test/${userId}/${i}`,
    })!);
    const inspect = async (url: string | null): Promise<Inspection> => {
      const index = items.findIndex(item => item.url === url);
      if (index < 0) throw new Error('Unexpected public URL');
      const [title, company, , text] = listings[index];
      const checkedAt = new Date().toISOString();
      return index === 8 ? { check: { status: 'expired', reason: 'closed', checkedAt } } :
        { check: { status: 'active', reason: 'posting', checkedAt }, detail: { title, company, description: text + '\n' + description } };
    };
    if (operation === 'preview') {
      const result = await previewResult(userId, { action: 'preview', id }, new AbortController().signal, inspect);
      process.stdout.write('\nRADAR_PREVIEW ' + JSON.stringify(result) + '\n');
      return;
    }
    const jobId = operation === 'daily' ? await enqueueDueSearch() : id;
    if (!jobId) throw new Error('Expected a due search');
    const job = await claimAiJobById(jobId);
    if (!job || job.userId !== userId || job.kind !== 'offer_radar' || job.resolvedAiConfig) throw new Error('Unexpected radar job');
    await processRadar(job, new AbortController().signal, {
      scan: async () => ({ items, found: items.length, duplicates: 0, held: 0, filtered: 0, cursors: undefined,
        sources: [{ name: 'Board', provider: 'Test', state: 'ok', count: items.length }] }), inspect,
    });
  } finally { await pool.end(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
