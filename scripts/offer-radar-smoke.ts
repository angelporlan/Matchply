/**
 * On-demand live comparison. Reads public boards only and never creates accounts, CRM rows or CVs.
 * node --import tsx scripts/offer-radar-smoke.ts --role "software engineer" --country ES --map --batches 4 --check 12
 */
import { parseArgs } from 'node:util';
import { downloadMapPage } from '@/lib/offer-import/public-page';
import { parseCriteria } from '@/lib/offer-radar/criteria';
import { listingKey, shortlist } from '@/lib/offer-radar/filter';
import { inspectOffer } from '@/lib/offer-radar/liveness';
import { searchMap } from '@/lib/offer-radar/map';
import { parallel } from '@/lib/offer-radar/net';
import { readBoard, scanOffers } from '@/lib/offer-radar/scan';
import type { RadarCard, SourceReport } from '@/lib/offer-radar/types';

async function main() {
  const { values } = parseArgs({ options: {
    role: { type: 'string', default: 'software engineer' }, country: { type: 'string', default: 'ES' },
    map: { type: 'boolean', default: false }, batches: { type: 'string', default: '1' }, check: { type: 'string', default: '0' },
  } });
  const batches = Number(values.batches), count = Number(values.check);
  if (!Number.isInteger(batches) || batches < 1 || batches > 10 || !Number.isInteger(count) || count < 0 || count > 100) {
    throw new Error('Use --batches 1..10 and --check 0..100');
  }
  const criteria = parseCriteria({ role: values.role, country: values.country, useMap: values.map });
  const date = new Date();
  const signal = AbortSignal.timeout(240000);
  const direct: RadarCard[] = [], catalog: RadarCard[] = [];
  const sources: SourceReport[] = [];
  const pages: { returned: number; repeated?: number; indexTotal?: number }[] = [];
  let cursors: Record<string, string> | undefined;
  for (let i = 0; i < batches; i++) {
    const scan = await scanOffers(criteria, {
      date, signal, cursors,
      board: async (...args) => {
        const batch = await readBoard(...args);
        direct.push(...batch.items);
        return batch;
      },
      map: async (filters, stop, now, previous) => {
        const batch = await searchMap(filters, stop, now, previous, async (args, cancel) => {
          const response = await downloadMapPage(args, cancel);
          const data = JSON.parse(response.html)?.result?.structuredContent;
          if (Array.isArray(data?.results)) pages.push({ returned: data.results.length,
            repeated: typeof data.repeated === 'number' ? data.repeated : undefined,
            indexTotal: typeof data.total === 'number' ? data.total : undefined });
          return response;
        });
        catalog.push(...batch.items);
        return batch;
      },
    });
    sources.push(...scan.sources);
    cursors = scan.cursors;
    if (!cursors || !Object.keys(cursors).length) break;
  }
  function compare(related: boolean) {
    const filter = (items: RadarCard[]) => shortlist(items, { ...criteria, mapSuggestions: related }, date);
    const all = filter([...direct, ...catalog]);
    const d = filter(direct), m = filter(catalog);
    const keys = new Set(m.items.map(item => listingKey(item.url)));
    return { direct: d.items.length, map: m.items.length, combined: all.items.length, duplicates: all.duplicates,
      filtered: all.filtered, held: all.held, directOnly: d.items.filter(item => !keys.has(listingKey(item.url))).length };
  }
  const strict = shortlist([...direct, ...catalog], criteria, date);
  const checks = await parallel(strict.items.slice(0, count), 4, signal, async item => (await inspectOffer(item.url, { signal })).check);
  const problems = sources.filter(r => !['ok', 'more'].includes(r.state)).map(({ name, state }) => ({ name, state }));
  const summary = {
    asOf: date.toISOString(), elapsedMs: Date.now() - date.getTime(), country: criteria.country, role: criteria.role,
    directSources: new Set(sources.filter(s => s.provider !== 'career-ops Map').map(s => s.name)).size,
    problems, morePages: Boolean(Object.keys(cursors ?? {}).length), mapPages: values.map ? pages : undefined,
    fetched: { direct: direct.length, map: catalog.length },
    strictTitle: compare(false), withMapSuggestions: values.map ? compare(true) : undefined,
    checked: checks.length, active: checks.filter(c => c.status === 'active').length,
    unknown: checks.filter(c => c.status === 'unknown').length, expired: checks.filter(c => c.status === 'expired').length,
  };
  process.stdout.write(JSON.stringify(summary, null, 2) + '\n');
  if (!direct.length || (values.map && !sources.some(s => s.provider === 'career-ops Map' && ['ok', 'more'].includes(s.state)))) {
    process.exitCode = 1;
  }
}

main().catch(error => {
  process.stderr.write((error instanceof Error ? error.message : 'RADAR_UNAVAILABLE') + '\n');
  process.exitCode = 1;
});
