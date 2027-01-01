import { and, eq } from 'drizzle-orm';
import { db } from '@/db';
import { radarItems } from '@/db/schema';
import { detectOfferLanguageRequirements } from '@/lib/curation-constraints';
import { compareJobTerms } from '@/lib/cv-optimization/facts';
import { extractRequirementsSection } from '@/lib/matching/offer-card';
import { requireUserFeature } from '@/lib/permissions';
import { onlyKeys, parseId } from './criteria';
import { inspectOffer, respectDeadline } from './liveness';
import { publishItemChecks, verifiedDates } from './publish';
import { radarBaseText } from './base';
import { RadarError, type RadarPreview } from './types';
import { workAuthorizationQuotes } from './work-authorization';

/** Only liveness, dates, recognized public skills and structured job requirements persist. Never send the employer a CV. */
export async function previewResult(userId: string, input: unknown, signal: AbortSignal, inspect = inspectOffer): Promise<RadarPreview> {
  onlyKeys(input, ['id', 'action']);
  const id = parseId(input.id);
  await requireUserFeature(userId, 'applications');
  const [row] = await db.select({ id: radarItems.id, card: radarItems.card }).from(radarItems)
    .where(and(eq(radarItems.userId, userId), eq(radarItems.id, id))).limit(1);
  if (!row) throw new RadarError('RADAR_NOT_FOUND', 404);
  const inspection = respectDeadline(await inspect(row.card.url, { signal, timeoutMs: 8500 }), row.card);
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

  const base = await radarBaseText(userId);
  const description = detail.description;
  const requirements = extractRequirementsSection(description).text;
  const languages = new Set(detectOfferLanguageRequirements(requirements).filter(lang => lang.required).map(lang => lang.evidence));
  return { check, description, ...verifiedDates(inspection), languages: Array.from(languages).slice(0, 5), workAuthorization: workAuthorizationQuotes(description),
    keywords: compareJobTerms(detail.title + '\n' + requirements, base) };
}
