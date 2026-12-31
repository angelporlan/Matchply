import { linkedInJobId, listingUrl, normalizeOfferUrl } from '@/lib/offer-import/types';
import { atsRoute } from '@/lib/offer-import/ats-route';
import { MAX_CHECK, MAX_RESULTS, RadarError } from './types';

export const MAX_RECEIPT_BYTES = 2 * 1024 * 1024;

/** This runs only on explicit extraction, without rendering HTML or visiting
 * tracking URLs. Rebuild public job URLs using just the numeric posting IDs. */
export function linkedInAlertLinks(input: string): string[] {
  if (input.length > MAX_RECEIPT_BYTES) throw new RadarError('RADAR_FILE_LIMIT');
  const text = input.replace(/=\r?\n/g, '').replace(/=3D/gi, '=');
  const links = new Set<string>();
  const tokens = text.match(/https?:\/\/[^\s<>"'()]+/gi) ?? [];
  for (const token of tokens) {
    let url: URL;
    try { url = new URL(token.replace(/[.,;!]+$/, '')); } catch { continue; }
    if (url.username || url.password || url.port || !/^\/(?:comm\/)?jobs\/view\//.test(url.pathname)) continue;
    const id = linkedInJobId(url.href);
    if (id && /^[1-9]\d{5,18}$/.test(id)) links.add(`https://www.linkedin.com/jobs/view/${id}/`);
    if (links.size > MAX_CHECK) throw new RadarError('RADAR_LIMIT');
  }
  return Array.from(links);
}

/** Parse on the client. Never transmit a local receipt, a profile, or unrelated fields. */
export function receiptLinks(input: string): string[] {
  if (input.length > MAX_RECEIPT_BYTES || new TextEncoder().encode(input).length > MAX_RECEIPT_BYTES) throw new RadarError('RADAR_FILE_LIMIT');
  const text = input.trim();
  if (!text) throw new RadarError('RADAR_INVALID');
  let values: unknown;
  if (text.startsWith('{') || text.startsWith('[')) {
    let data: unknown;
    try { data = JSON.parse(text); } catch { throw new RadarError('RADAR_INVALID'); }
    const receipt = data as { version?: unknown; added_urls?: unknown };
    if (Array.isArray(data)) values = data;
    else if (receipt?.version === 'careerops.scan.receipt@1') values = receipt.added_urls;
  } else values = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  if (!Array.isArray(values)) throw new RadarError('RADAR_INVALID');
  const links = new Map<string, string>();
  for (const value of values) {
    if (typeof value !== 'string' || value.length > 2000 || !/^https?:\/\/\S+$/i.test(value)) throw new RadarError('RADAR_SOURCE');
    try {
      const url = new URL(normalizeOfferUrl(value));
      const href = listingUrl(url);
      if (href.length > 2000) throw new Error();
      const key = atsRoute(url)?.key ?? href;
      if (!links.has(key)) links.set(key, href);
    } catch { throw new RadarError('RADAR_SOURCE'); }
    if (links.size > MAX_RESULTS) throw new RadarError('RADAR_FILE_LIMIT');
  }
  if (!links.size) throw new RadarError('RADAR_EMPTY_FILE');
  return Array.from(links.values());
}

export function receiptBatches(input: string): string[][] {
  const links = receiptLinks(input);
  const batches: string[][] = [];
  for (let i = 0; i < links.length; i += MAX_CHECK) batches.push(links.slice(i, i + MAX_CHECK));
  return batches;
}
