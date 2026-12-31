import { normalizeCompanyName } from '@/lib/company-name';
import { inspectOffer, type CheckOptions } from '@/lib/offer-radar/liveness';
import { extractOffer, isOfferAccessWall } from './extract';
import { downloadPublicPage, type PublicPage } from './public-page';
import { normalizeOfferUrl, offerPlatform, type ImportedOffer } from './types';

/** Prefer matching, complete public ATS evidence. Reuse an HTML response for
 * isolated descriptions without a recognizable apply button. Never fetch it twice. */
export async function readPublicPosting(url: string, signal: AbortSignal, download = downloadPublicPage,
  api?: CheckOptions['api']): Promise<ImportedOffer | null> {
  const read: { page?: PublicPage } = {};
  const { check, detail } = await inspectOffer(url, {
    signal, timeoutMs: 5000, api,
    page: async (target, stop) => (read.page = await download(target, stop)),
  });
  if (check.status === 'expired') throw new Error('OFFER_EXPIRED');
  if (check.reason === 'blocked' || check.reason === 'unsafe') throw new Error('OFFER_PORTAL_BLOCKED');
  if (check.reason === 'redirect') return null;
  const page = read.page;
  if (page && isOfferAccessWall(page.html)) throw new Error('OFFER_PORTAL_BLOCKED');
  const data = detail && check.status === 'active'
    ? { jobTitle: detail.title, company: detail.company, description: detail.description, isolatedDescription: true }
    : page && check.reason === 'ambiguous' ? extractOffer(page.html, page.url) : null;
  const company = normalizeCompanyName(data?.company);
  if (!data?.isolatedDescription || !data.jobTitle?.trim() || data.jobTitle.length > 240 || !company) return null;
  const source = normalizeOfferUrl(page?.url ?? url);
  return { jobTitle: data.jobTitle.trim(), company, jobDescription: data.description,
    url: source, platform: offerPlatform(source), sourceMethod: 'direct', sources: [source] };
}
