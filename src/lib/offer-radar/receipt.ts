import { hasPrivateParameters, linkedInJobId } from '@/lib/offer-import/types';
import { MAX_CHECK, RadarError } from './types';

/** This runs only on explicit extraction, without rendering HTML or visiting
 * tracking URLs. Rebuild public job URLs using just the numeric posting IDs. */
export function linkedInAlertLinks(input: string): string[] {
  if (input.length > 2 * 1024 * 1024) throw new RadarError('RADAR_LIMIT');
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
  const text = input.trim();
  if (!text || text.length > 2 * 1024 * 1024) throw new RadarError('RADAR_LIMIT');
  let values: unknown;
  if (text.startsWith('{') || text.startsWith('[')) {
    let data: unknown;
    try { data = JSON.parse(text); } catch { throw new RadarError('RADAR_INVALID'); }
    const receipt = data as { version?: unknown; added_urls?: unknown };
    if (Array.isArray(data)) values = data;
    else if (receipt?.version === 'careerops.scan.receipt@1') values = receipt.added_urls;
  } else values = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  if (!Array.isArray(values)) throw new RadarError('RADAR_INVALID');
  const links = Array.from(new Set(values.map(value => {
    if (typeof value !== 'string' || value.length > 2000 || !/^https?:\/\/\S+$/i.test(value)) throw new RadarError('RADAR_SOURCE');
    try {
      const url = new URL(value);
      if (url.username || url.password || hasPrivateParameters(url)) throw new Error();
      url.hash = '';
      return url.href;
    } catch { throw new RadarError('RADAR_SOURCE'); }
  })));
  if (!links.length || links.length > MAX_CHECK) throw new RadarError('RADAR_LIMIT');
  return links;
}
