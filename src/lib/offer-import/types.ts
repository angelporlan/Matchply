export type OfferPlatform = 'linkedin' | 'infojobs' | 'indeed' | 'other';
export type OfferImportStage = 'reading' | 'searching' | 'structuring';
export type ImportedOffer = {
  jobTitle: string;
  company: string;
  jobDescription: string;
  url: string;
  platform: OfferPlatform;
  sourceMethod: 'direct' | 'web_search' | 'manual';
  sources: string[];
};

export function offerPlatform(rawUrl: string): OfferPlatform {
  let host: string;
  try { host = new URL(rawUrl).hostname.toLowerCase(); } catch { return 'other'; }
  if (host === 'linkedin.com' || host.endsWith('.linkedin.com')) return 'linkedin';
  if (host === 'infojobs.net' || host.endsWith('.infojobs.net')) return 'infojobs';
  if (host === 'indeed.com' || host.endsWith('.indeed.com') || host === 'indeed.es' || host.endsWith('.indeed.es')) return 'indeed';
  return 'other';
}

// Older manual captures defaulted to LinkedIn even with a link to a different portal.
export function displayOfferPlatform(offer: { platform: string; url?: string | null; source?: string | null }) {
  return !offer.source && offer.url && offer.platform === 'linkedin' ? offerPlatform(offer.url) : offer.platform;
}

export function linkedInJobId(rawUrl: string): string | null {
  if (offerPlatform(rawUrl) !== 'linkedin') return null;
  return new URL(rawUrl).pathname.match(/\/jobs\/view\/(?:[^/]*-)?(\d+)\/?$/)?.[1] || null;
}

/** Public postings should never carry credentials, signed downloads or private invitations. */
export function hasPrivateParameters(url: URL) {
  return Array.from(url.searchParams.keys()).some(key =>
    /^(?:(?:access|refresh|id|auth|private|invite|session)[_-]?)?token$|^(?:password|passwd|secret|signature|api[_-]?key|authorization|x-amz-(?:credential|signature|security-token)|x-goog-signature)$/i.test(key.trim()));
}

const TRACKING = /^(utm_.+|trk|trackingId|refId|ref|source|fbclid|gclid|gh_src|lever-source|lever-origin|ashby_source)$/i;

/** Strip tracking before a public URL leaves the device, preserving functional query keys. */
export function listingUrl(url: URL) {
  for (const key of Array.from(url.searchParams.keys())) if (TRACKING.test(key)) url.searchParams.delete(key);
  url.searchParams.sort();
  url.hash = '';
  return url.href;
}

/** Keep functional query parameters on other portals. */
export function normalizeOfferUrl(rawUrl: string): string {
  const url = new URL(rawUrl.trim());
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || hasPrivateParameters(url) ||
      (url.port && !['80', '443'].includes(url.port))) throw new Error('OFFER_URL_INVALID');
  url.hash = '';
  const jobId = linkedInJobId(url.toString());
  if (offerPlatform(url.toString()) === 'linkedin') {
    if (!jobId) throw new Error('OFFER_URL_INVALID');
    return `https://www.linkedin.com/jobs/view/${jobId}/`;
  }
  return url.toString();
}

/** LinkedIn's results pane copies a search URL even when a single job is selected.
 * Normalize only at user entry. A listing is never acceptable as fetched evidence. */
export function normalizePastedOfferUrl(raw: string): string {
  const url = new URL(raw.trim());
  if (offerPlatform(url.href) === 'linkedin' && !linkedInJobId(url.href)
    && /^\/jobs(?:\/(?:search|collections)(?:\/[^/]*)*)?\/?$/.test(url.pathname)) {
    const ids = url.searchParams.getAll('currentJobId');
    if (ids.length === 1 && /^\d{1,20}$/.test(ids[0])) url.pathname = `/jobs/view/${ids[0]}/`;
  }
  // A public LinkedIn job is fully identified by its path. Strip the entire
  // query on the device, including signed tracking parameters, before sending.
  if (linkedInJobId(url.href)) url.search = '';
  return normalizeOfferUrl(url.href);
}

export function sameOfferUrl(candidate: string, expected: string): boolean {
  try {
    const normalizedCandidate = normalizeOfferUrl(candidate);
    const normalizedExpected = normalizeOfferUrl(expected);
    const id = linkedInJobId(normalizedExpected);
    return id ? linkedInJobId(normalizedCandidate) === id : normalizedCandidate === normalizedExpected;
  } catch { return false; }
}

export function usableOfferDescription(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length >= 80 && value.length <= 120_000;
}
