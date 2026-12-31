import { createHash } from 'node:crypto';
import { and, eq, inArray, or, sql } from 'drizzle-orm';
import { db } from '@/db';
import { jobOffers, radarItems } from '@/db/schema';
import type { PlanDb } from '@/lib/plan-store';
import { atsRoute } from './ats-route';
import { assertPublicOfferUrl } from './public-page';
import { linkedInJobId, listingUrl } from './types';

/** Preserve job identifiers and functional parameters; discard tracking for deduplication. */
export function discoveryUrl(raw: string): string {
  return listingUrl(assertPublicOfferUrl(raw));
}
export function discoveryIdentity(raw: string): string {
  const id = linkedInJobId(raw);
  if (id) return `linkedin:${id}`;
  const url = new URL(discoveryUrl(raw));
  const route = atsRoute(url);
  if (route) return route.key;
  return `${url.hostname.replace(/^www\./, '')}${url.pathname.replace(/\/$/, '')}${url.search}`;
}

/** IDs are scoped to a portal and often to a tenant. A matching number alone
 * is insufficient evidence after a redirect or in a search citation. */
export function samePublicPosting(candidate: string, expected: string) {
  try {
    const a = new URL(discoveryUrl(candidate));
    const b = new URL(discoveryUrl(expected));
    if (discoveryIdentity(a.href) === discoveryIdentity(b.href)) return true;
    if (a.search || b.search) return false;
    if (a.hostname === b.hostname && /^[\w-]+\.wd\d+\.myworkdayjobs\.com$/.test(a.hostname)) {
      const path = (url: URL) => url.pathname.replace(/^\/[a-z]{2}-[A-Z]{2}\//, '/').replace(/\/$/, '');
      return /^\/[\w-]+\/job\//.test(path(a)) && path(a) === path(b);
    }
    return [a, b].every(url => ['careers.prosegur.com', 'careers-es.prosegur.com'].includes(url.hostname))
      && a.pathname === b.pathname;
  } catch { return false; }
}

export function externalIdentity(offer: { url: string }) {
  const linkedinId = linkedInJobId(offer.url);
  return linkedinId ? { externalSource: 'linkedin', externalId: linkedinId }
    : { externalSource: 'offer_discovery', externalId: createHash('sha256').update(discoveryIdentity(offer.url)).digest('hex') };
}

// Leave foreign integration IDs intact when a person corrects a link in Matchply.
export async function identityAfterLinkEdit(tx: PlanDb, userId: string, offerId: string, source: string | null, url: string | null) {
  await tx.update(radarItems).set({ offerId: null }).where(and(
    eq(radarItems.userId, userId), eq(radarItems.offerId, offerId),
  ));
  if (source && !['offer_discovery', 'linkedin'].includes(source)) return {};
  return url && (source === 'offer_discovery' || linkedInJobId(url)) ? externalIdentity({ url })
    : { externalSource: null, externalId: null };
}

/** Query only matching URL paths/identities, including archived offers; never load the user's whole board. */
export async function existingOfferKeys(userId: string, offers: { url: string }[], executor: typeof db = db) {
  const keys = new Map<string, string>();
  if (!offers.length) return keys;
  const identifiers = new Map<string, string>();
  const paths = new Set<string>();
  const linkedin = new Set<string>();
  const amazon = new Set<string>();
  const workday = new Set<string>();
  const discovered = new Set<string>();
  const atsIds = new Set<string>();
  for (const offer of offers) {
    const identity = externalIdentity(offer);
    const url = new URL(discoveryUrl(offer.url));
    const route = atsRoute(url);
    if (route) {
      if (route.applicationPath) {
        paths.add(route.key);
        paths.add(url.hostname + route.applicationPath);
      } else if (route.workday) workday.add(route.id);
      else atsIds.add(route.id);
      if (route.key.startsWith('atoz.amazon/jobs/job/')) amazon.add(route.id);
      if (route.greenhouse === 'elastic') paths.add('jobs.elastic.co/jobs');
      if (route.greenhouse === 'mongodb') paths.add('mongodb.com/careers/job');
      if (route.greenhouse === 'wizeline') paths.add('wizeline.ai/careers/job');
    }
    identifiers.set(`${identity.externalSource}:${identity.externalId}`, discoveryIdentity(offer.url));
    (identity.externalSource === 'linkedin' ? linkedin : discovered).add(identity.externalId);
    paths.add(`${url.hostname.replace(/^www\./, '')}${url.pathname.replace(/\/$/, '')}`);
  }
  // Apply URL normalisation once per row even for a scan with hundreds of candidates.
  const path = sql`rtrim(split_part(split_part(regexp_replace(${jobOffers.url}, '^https?://(www[.])?', '', 'i'), '?', 1), '#', 1), '/')`;
  const conditions = [
    inArray(path, Array.from(paths)),
    // Imported/manual rows may predate canonical ATS identities or use a different localized slug.
    // These are only candidates. Compare the full tenant-aware identity again below.
    atsIds.size ? inArray(sql`substring(${path} from '/(?:of-i|rf-)?([0-9A-Za-z]{6,64}|[a-fA-F0-9-]{36})(?:-[^/]*|/apply|/application)?$')`, Array.from(atsIds)) : undefined,
    amazon.size ? inArray(sql`substring(${path} from '^amazon[.]jobs/(?:[A-Za-z-]+/)?jobs/([0-9]{6,12})(?:/[^/]+)?$')`, Array.from(amazon)) : undefined,
    workday.size ? inArray(sql`substring(${path} from '_([A-Za-z0-9-]{1,100})(?:/apply)?$')`, Array.from(workday)) : undefined,
    discovered.size ? and(eq(jobOffers.externalSource, 'offer_discovery'), inArray(jobOffers.externalId, Array.from(discovered))) : undefined,
    linkedin.size ? and(eq(jobOffers.externalSource, 'linkedin'), inArray(jobOffers.externalId, Array.from(linkedin))) : undefined,
    // Keep the pattern constant. An alternation of thousands of IDs can exceed PostgreSQL's regex limit.
    linkedin.size ? inArray(sql`substring(lower(${path}) from '^(?:[^/]+[.])?linkedin[.]com/(?:[^/]+/)*jobs/view/(?:[^/]*-)?([0-9]+)$')`,
      Array.from(linkedin)) : undefined,
  ];
  const existing = await executor.select({ id: jobOffers.id, url: jobOffers.url, externalSource: jobOffers.externalSource, externalId: jobOffers.externalId })
    .from(jobOffers).where(and(eq(jobOffers.userId, userId), or(...conditions)));
  for (const row of existing) {
    if (row.url) try { keys.set(discoveryIdentity(row.url), row.id); } catch { /* Legacy URLs can be malformed. */ }
    const original = identifiers.get(`${row.externalSource}:${row.externalId}`);
    if (original) keys.set(original, row.id);
  }
  return keys;
}
