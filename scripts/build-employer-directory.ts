/**
 * Regenerate the offline index from a clean, public employers/ tree. No installs
 * or network access. Only the name and the canonical supported board survive.
 * node --import tsx scripts/build-employer-directory.ts /path/to/career-ops
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { parseBoard } from '@/lib/offer-radar/boards';

const checkout = process.argv[2];
if (!checkout) throw new Error('Provide the path to a career-ops checkout');
const git = (...args: string[]) => execFileSync('git', ['-C', resolve(checkout), ...args], { encoding: 'utf8' }).trim();
if (git('status', '--porcelain', '--', 'employers')) throw new Error('Use an unmodified employer registry');
const revision = git('rev-parse', 'HEAD');
const date = git('log', '-1', '--format=%cs');
const files = git('ls-tree', '-r', '--name-only', 'HEAD', 'employers/boards').split('\n');
const boards = new Map<string, [string, string, string]>();
const providers: Record<string, number> = {};
const phenom = new Set<string>();
let retired = 0, unsupported = 0;
for (const file of files) {
  if (!/^employers\/boards\/[a-z0-9-]+\/[a-z0-9_-]+\.ndjson$/.test(file)) continue;
  for (const line of readFileSync(join(checkout, file), 'utf8').split('\n')) {
    if (!line.trim()) continue;
    const row = JSON.parse(line);
    if (row.retired) { retired++; continue; }
    if (typeof row.name !== 'string' || typeof row.careers_url !== 'string' || row.ats !== file.split('/')[2]) {
      throw new Error('Invalid employer data in ' + file);
    }
    const url = row.ats === 'successfactors' ? row.careers_url.replace(/\/$/, '') + '/search/' : row.careers_url;
    try {
      const board = parseBoard({ name: row.name, url });
      if (row.ats === 'phenom') {
        const site = new URL(board.url);
        if (site.pathname !== '/' || site.host !== row.board || row.own_domain_mark?.mark !== 'phenompeople-assets') {
          unsupported++;
          continue;
        }
        board.provider = 'Phenom';
        board.endpoint = site.origin + '/widgets';
        phenom.add(site.host);
      }
      if (board.provider === 'HTML' || board.provider.toLowerCase() !== row.ats) { unsupported++; continue; }
      if (boards.has(board.endpoint)) continue;
      boards.set(board.endpoint, [board.name, board.url, board.provider]);
      providers[board.provider] = (providers[board.provider] ?? 0) + 1;
    } catch { unsupported++; }
  }
}
if (!boards.size) throw new Error('No supported boards');
const entries = Array.from(boards.values()).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
const payload = gzipSync(JSON.stringify(entries), { level: 9 });
const dir = 'src/assets/employers';
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, 'boards.json.gz'), payload);
writeFileSync(join(dir, 'phenom.json'), JSON.stringify(Array.from(phenom).sort(), null, 2) + '\n');
const metadata = { revision, date, count: boards.size, providers };
writeFileSync(join(dir, 'manifest.json'), JSON.stringify(metadata, null, 2) + '\n');
const upstream = 'https://github.com/career-ops-hq/career-ops/tree/' + revision + '/employers';
const notice = [
  'Matchply · Employer directory',
  'Employer registry by the career-ops contributors, CC BY 4.0, ' + upstream,
  'Adaptation by Matchply. Only names and supported careers links are included.',
  'Retired entries are omitted. Links are normalized and SuccessFactors uses the public search page.',
  'This directory contains no job descriptions. Job postings remain with their respective publishers.',
  readFileSync(join(checkout, 'employers/THIRD_PARTY_NOTICES.md'), 'utf8'),
  readFileSync(join(checkout, 'employers/LICENSE'), 'utf8'),
].join('\n\n');
writeFileSync('public/employer-directory-credits.txt', notice);
console.log({ ...metadata, retired, unsupported, bytes: payload.byteLength });
