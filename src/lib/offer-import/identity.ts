import { createHash } from 'node:crypto';
import { and, eq, or, sql } from 'drizzle-orm';
import { db } from '@/db';
import { jobOffers } from '@/db/schema';
import { assertPublicOfferUrl } from './public-page';
import { linkedInJobId } from './types';

const TRACKING = /^(utm_.+|trk|trackingId|refId|ref|source|fbclid|gclid)$/i;
/** Preserve job identifiers and functional parameters; discard tracking for deduplication. */
export function discoveryUrl(raw: string): string {
  const url = assertPublicOfferUrl(raw);
  for (const key of Array.from(url.searchParams.keys())) if (TRACKING.test(key)) url.searchParams.delete(key);
  url.searchParams.sort();
  return url.toString();
}
export function discoveryIdentity(raw: string): string {
  const id = linkedInJobId(raw);
  if (id) return `linkedin:${id}`;
  const url = new URL(discoveryUrl(raw));
  return `${url.hostname.replace(/^www\./, '')}${url.pathname.replace(/\/$/, '')}${url.search}`;
}

export function externalIdentity(offer: { url: string }) {
  const linkedinId = linkedInJobId(offer.url);
  return linkedinId ? { externalSource: 'linkedin', externalId: linkedinId }
    : { externalSource: 'offer_discovery', externalId: createHash('sha256').update(discoveryIdentity(offer.url)).digest('hex') };
}

/** Query only matching URL paths/identities, including archived offers; never load the user's whole board. */
export async function existingOfferKeys(userId: string, offers: { url: string }[], executor: typeof db = db) {
  const keys = new Map<string, string>();
  if (!offers.length) return keys;
  const conditions = offers.map(offer => {
    const identity = externalIdentity(offer);
    const linkedinId = linkedInJobId(offer.url);
    const url = new URL(offer.url);
    const path = `${url.hostname.replace(/^www\./, '')}${url.pathname.replace(/\/$/, '')}`;
    return or(and(eq(jobOffers.externalSource, identity.externalSource), eq(jobOffers.externalId, identity.externalId)),
      ...(linkedinId ? [sql`${jobOffers.url} ~* ${`^https?://([^/]+[.])?linkedin[.]com/jobs/view/([^/]*-)?${linkedinId}([/?#]|$)`}`] : []),
      sql`rtrim(split_part(split_part(regexp_replace(${jobOffers.url}, '^https?://(www[.])?', ''), '?', 1), '#', 1), '/') = ${path}`);
  });
  const existing = await executor.select({ id: jobOffers.id, url: jobOffers.url, externalSource: jobOffers.externalSource, externalId: jobOffers.externalId })
    .from(jobOffers).where(and(eq(jobOffers.userId, userId), or(...conditions)));
  for (const row of existing) {
    if (row.url) try { keys.set(discoveryIdentity(row.url), row.id); } catch { /* Legacy URLs can be malformed. */ }
    if (row.externalSource === 'linkedin' && row.externalId) keys.set(`linkedin:${row.externalId}`, row.id);
    for (const offer of offers) {
      const identity = externalIdentity(offer);
      if (row.externalSource === identity.externalSource && row.externalId === identity.externalId) keys.set(discoveryIdentity(offer.url), row.id);
    }
  }
  return keys;
}
