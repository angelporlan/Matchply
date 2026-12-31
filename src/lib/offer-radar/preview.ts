import { and, desc, eq } from 'drizzle-orm';
import { db } from '@/db';
import { cvs, radarItems } from '@/db/schema';
import { detectOfferLanguageRequirements } from '@/lib/curation-constraints';
import { getCvAccess } from '@/lib/cv-access';
import { compareJobTerms } from '@/lib/cv-optimization/facts';
import { baseCvForAiColumns } from '@/lib/job-offer-queries';
import { extractRequirementsSection } from '@/lib/matching/offer-card';
import { requireUserFeature } from '@/lib/permissions';
import { onlyKeys, parseId } from './criteria';
import { inspectOffer } from './liveness';
import { publishItemChecks, verifiedDates } from './publish';
import { RadarError, type RadarPreview } from './types';
import { workAuthorizationQuotes } from './work-authorization';

/** Only liveness and public posting dates persist. Never give the remote site a CV, profile or search query. */
export async function previewResult(userId: string, input: unknown, signal: AbortSignal, inspect = inspectOffer): Promise<RadarPreview> {
  onlyKeys(input, ['id', 'action']);
  const id = parseId(input.id);
  await requireUserFeature(userId, 'applications');
  const [row] = await db.select({ id: radarItems.id, card: radarItems.card }).from(radarItems)
    .where(and(eq(radarItems.userId, userId), eq(radarItems.id, id))).limit(1);
  if (!row) throw new RadarError('RADAR_NOT_FOUND', 404);
  const inspection = await inspect(row.card.url, { signal, timeoutMs: 8500 });
  signal.throwIfAborted();
  const { check, detail } = inspection;
  const applied = await db.transaction(tx => publishItemChecks(tx, userId, [{ ...row, inspection }]));
  if (!applied.has(id)) {
    const [current] = await db.select({ status: radarItems.checkStatus, reason: radarItems.checkReason, at: radarItems.checkedAt })
      .from(radarItems).where(and(eq(radarItems.userId, userId), eq(radarItems.id, id))).limit(1);
    if (current?.status === 'expired' && current.at && current.reason) {
      return { check: { status: 'expired', reason: current.reason as RadarPreview['check']['reason'], checkedAt: current.at.toISOString() } };
    }
    throw new RadarError('RADAR_CONFLICT', 409);
  }
  if (check.status !== 'active' || !detail?.description) return { check };

  const { baseCvId } = await getCvAccess(userId);
  const [source] = baseCvId ? await db.select(baseCvForAiColumns).from(cvs)
    .where(and(eq(cvs.userId, userId), eq(cvs.id, baseCvId), eq(cvs.isBase, true)))
    .orderBy(desc(cvs.isBase), desc(cvs.isPrincipal)).limit(1) : [];
  const description = detail.description;
  const requirements = extractRequirementsSection(description).text;
  const languages = new Set(detectOfferLanguageRequirements(requirements).filter(lang => lang.required).map(lang => lang.evidence));
  return { check, description, ...verifiedDates(inspection), languages: Array.from(languages).slice(0, 5), workAuthorization: workAuthorizationQuotes(description),
    keywords: compareJobTerms(detail.title + '\n' + requirements, source?.content ?? '') };
}
