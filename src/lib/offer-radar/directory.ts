import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { gunzip } from 'node:zlib';
import manifest from '@/assets/employers/manifest.json';
import { parseDiscoveryCriteria } from '@/lib/offer-discovery/criteria';
import { RadarError, type BoardLookup } from './types';

type Entry = [name: string, url: string, provider: string, key: string];
const separators = new RegExp('[^\\p{L}\\p{N}]+', 'gu');
const fold = (value: string) => value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(separators, ' ').trim();
const chunk = 12;

// Lazy, process-local, public data only. Neither user input nor search results are cached.
let entries: Promise<Entry[]> | undefined;
async function loadDirectory(): Promise<Entry[]> {
  const file = await readFile(path.join(process.cwd(), 'src/assets/employers/boards.json.gz'));
  const decoded = await promisify(gunzip)(file, { maxOutputLength: 16 * 1024 * 1024 });
  const data: [string, string, string][] = JSON.parse(decoded.toString('utf8'));
  if (!Array.isArray(data) || data.length !== manifest.count) throw new Error('Invalid employer directory');
  return data.map(([name, url, provider]) => [name, url, provider, fold(name)]);
}

export async function employerBoards(input: string, page = 1): Promise<BoardLookup> {
  let query: string;
  try { query = fold(parseDiscoveryCriteria({ role: input })?.role ?? ''); }
  catch { throw new RadarError('RADAR_INVALID'); }
  if (query.length < 2 || !Number.isSafeInteger(page) || page < 1 || page > Math.ceil(manifest.count / chunk)) {
    throw new RadarError('RADAR_INVALID');
  }
  const source = await (entries ??= loadDirectory().catch(() => { entries = undefined; throw new RadarError('RADAR_UNAVAILABLE', 503); }));
  const groups: Entry[][] = [[], [], [], []];
  for (const entry of source) {
    const key = entry[3];
    const start = key.indexOf(query);
    if (start < 0) continue;
    groups[key === query ? 0 : start === 0 ? 1 : key[start - 1] === ' ' ? 2 : 3].push(entry);
  }
  const matches = groups.flat();
  return {
    page, total: matches.length, pages: Math.ceil(matches.length / chunk), updated: manifest.date,
    credits: '/employer-directory-credits.txt',
    boards: matches.slice((page - 1) * chunk, page * chunk).map(([name, url, provider]) => ({ name, url, provider })),
  };
}
