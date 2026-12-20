import { and, eq, sql } from 'drizzle-orm';
import { db } from '@/db';
import { jobOffers } from '@/db/schema';
import { findOrCreateCompany } from '@/lib/company-service';
import { normalizeCompanyName } from '@/lib/company-name';
import { NEUTRAL_COMPANY } from '@/lib/offer-fields';
import { discoveryIdentity, discoveryUrl, existingOfferKeys, externalIdentity } from './identity';
import { linkedInJobId, normalizePastedOfferUrl, offerPlatform, type OfferPlatform } from './types';

export type OfferDraft = {
  title: string;
  company: string;
  url: string;
  platform: OfferPlatform;
  description: string;
};

export function validateOfferDraft(draft: OfferDraft): OfferDraft {
  if (!draft || typeof draft.title !== 'string' || typeof draft.company !== 'string' ||
      typeof draft.description !== 'string' || typeof draft.url !== 'string' ||
      !['linkedin', 'infojobs', 'indeed', 'other'].includes(draft.platform) ||
      !draft.title.trim() || draft.title.length > 240 || draft.description.length > 120_000 ||
      draft.url.length > 2000 || [draft.title, draft.description, draft.url].some(value => value.includes('\0'))) {
    throw new Error('INVALID_INPUT');
  }
  const company = normalizeCompanyName(draft.company);
  if (!company) throw new Error('INVALID_INPUT');
  let url = '';
  try { if (draft.url.trim()) url = discoveryUrl(normalizePastedOfferUrl(draft.url)); }
  catch { throw new Error('OFFER_URL_INVALID'); }
  return { title: draft.title.trim(), company, description: draft.description.trim(),
    url, platform: url ? offerPlatform(url) : draft.platform };
}

/** A second click, a lost response and a link already on the board must not overwrite an application. */
export async function captureOffer(userId: string, input: OfferDraft, requestId: string) {
  if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(requestId)) throw new Error('INVALID_REQUEST_ID');
  const draft = validateOfferDraft(input);
  const linkedinId = linkedInJobId(draft.url);
  return db.transaction(async tx => {
    // Discovery takes this same user lock before checking and publishing its results.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`usage:${userId}`}))`);
    const existing = async () => {
      if (!draft.url) return null;
      const keys = await existingOfferKeys(userId, [draft], tx);
      return keys.get(discoveryIdentity(draft.url));
    };
    const previous = await existing();
    if (previous) return { id: previous, created: false, companyId: null };
    const [replay] = await tx.select({ id: jobOffers.id, title: jobOffers.title, company: jobOffers.company,
      url: jobOffers.url, sameText: sql<boolean>`coalesce(${jobOffers.description}, '') = ${draft.description}` })
      .from(jobOffers).where(and(eq(jobOffers.userId, userId), eq(jobOffers.id, requestId))).limit(1);
    if (replay) {
      if (replay.title !== draft.title || replay.company.toLowerCase() !== draft.company.toLowerCase() ||
          (replay.url ?? '') !== draft.url || !replay.sameText) throw new Error('OFFER_REQUEST_CONFLICT');
      return { id: replay.id, created: false, companyId: null };
    }
    const company = draft.company !== NEUTRAL_COMPANY ? await findOrCreateCompany(userId, draft.company, tx) : null;
    const [saved] = await tx.insert(jobOffers).values({
      id: requestId, userId, title: draft.title, company: company?.name ?? draft.company, companyId: company?.id ?? null,
      description: draft.description || null, url: draft.url || null, platform: draft.platform, status: 'interested',
      ...(linkedinId ? { externalSource: 'linkedin', externalId: linkedinId } : {}),
    }).onConflictDoNothing().returning({ id: jobOffers.id, companyId: jobOffers.companyId });
    if (saved) return { ...saved, created: true };
    const id = await existing();
    if (!id) throw new Error('OFFER_REQUEST_CONFLICT');
    return { id, created: false, companyId: null };
  });
}

/** Keep the link identity in sync and hide outdated scores without loading long descriptions. */
export async function editCapturedOffer(userId: string, offerId: string, input: OfferDraft) {
  const draft = validateOfferDraft(input);
  return db.transaction(async tx => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`usage:${userId}`}))`);
    const owned = and(eq(jobOffers.id, offerId), eq(jobOffers.userId, userId));
    const [offer] = await tx.select({ companyId: jobOffers.companyId, cvId: jobOffers.cvId, url: jobOffers.url,
      externalSource: jobOffers.externalSource }).from(jobOffers).where(owned).limit(1).for('update');
    if (!offer) throw new Error('OFFER_NOT_FOUND');
    const changed = (offer.url ?? '') !== draft.url;
    if (changed && draft.url) {
      const match = (await existingOfferKeys(userId, [draft], tx)).get(discoveryIdentity(draft.url));
      if (match && match !== offerId) throw new Error('DUPLICATE_OFFER');
    }
    const company = draft.company !== NEUTRAL_COMPANY ? await findOrCreateCompany(userId, draft.company, tx) : null;
    const name = company?.name ?? draft.company;
    // Leave identifiers assigned by third-party integrations intact.
    const fromDiscovery = offer.externalSource === 'offer_discovery';
    const identity = changed && (!offer.externalSource || offer.externalSource === 'linkedin' || fromDiscovery)
      ? draft.url && (fromDiscovery || linkedInJobId(draft.url)) ? externalIdentity(draft) : { externalSource: null, externalId: null }
      : {};
    await tx.update(jobOffers).set({
      ...identity, title: draft.title, company: name, companyId: company?.id ?? null,
      description: draft.description || null, url: draft.url || null, platform: draft.platform, updatedAt: new Date(),
      matchInputHash: sql`case when ${jobOffers.title} = ${draft.title} and ${jobOffers.company} = ${name}
        and ${jobOffers.platform} = ${draft.platform} and coalesce(${jobOffers.description}, '') = ${draft.description}
        and coalesce(${jobOffers.url}, '') = ${draft.url} then ${jobOffers.matchInputHash} else null end`,
    }).where(owned);
    return { previousCompanyId: offer.companyId, companyId: company?.id, cvId: offer.cvId };
  });
}
