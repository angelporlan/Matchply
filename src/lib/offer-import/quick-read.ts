import { normalizeCompanyName } from '@/lib/company-name';
import { extractOffer, isOfferAccessWall } from './extract';
import { downloadPublicPage } from './public-page';
import { readUnexpiredPage } from '@/lib/offer-radar/liveness';
import { linkedInJobId, normalizeOfferUrl, offerPlatform, sameOfferUrl, type ImportedOffer } from './types';

/** A complete, independently identifiable posting needs neither a model rewrite nor an AI credit. */
export async function readPublicPosting(url: string, signal: AbortSignal, download = downloadPublicPage): Promise<ImportedOffer | null> {
  const page = await readUnexpiredPage(url, AbortSignal.any([signal, AbortSignal.timeout(5_000)]), download);
  if (isOfferAccessWall(page.html)) throw new Error('OFFER_PORTAL_BLOCKED');
  if (linkedInJobId(url) && !sameOfferUrl(page.url, url)) return null;
  const data = extractOffer(page.html, page.url);
  const company = normalizeCompanyName(data?.company);
  if (!data?.isolatedDescription || !data.jobTitle?.trim() || data.jobTitle.length > 240 || !company) return null;
  return { jobTitle: data.jobTitle.trim(), company, jobDescription: data.description,
    url: normalizeOfferUrl(page.url), platform: offerPlatform(page.url), sourceMethod: 'direct', sources: [page.url] };
}
