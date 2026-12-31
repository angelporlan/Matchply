import { createJobOffer, startOfferMatchAction } from '@/app/dashboard/applications/actions';
import type { OfferDraft } from '@/lib/offer-import/capture';
import { refreshPlanUsage, reportPlanRestriction } from '@/lib/plan-presentation';

type CaptureResult =
  | { status: 'failed'; code: string; id: string | null }
  | { status: 'existing' | 'saved'; id: string }
  | { status: 'analyzing'; id: string; href: string };

// Keep the same request ID across a lost response. If the job already belongs to the board,
// reuse the card without replacing its details or silently ordering a new analysis.
export async function saveOffer(
  draft: OfferDraft,
  requestId: string,
  analyze: boolean,
  savedId: string | null = null,
  revalidate = true,
): Promise<CaptureResult> {
  let id = savedId;
  try {
    if (!id) {
      const saved = await createJobOffer(draft, requestId, revalidate);
      if (!saved.success) return { status: 'failed', code: saved.code, id: null };
      if (!saved.created && saved.id !== requestId) return { status: 'existing', id: saved.id };
      id = saved.id;
    }
    if (!analyze) return { status: 'saved', id };
    const match = await startOfferMatchAction(id, requestId);
    if (!match.success) {
      reportPlanRestriction(match, 'match-single');
      return { status: 'failed', id, code: match.code };
    }
    refreshPlanUsage();
    return { status: 'analyzing', id, href: `/dashboard/applications/offer/${id}?matchJob=${match.jobId}` };
  } catch {
    return { status: 'failed', id, code: 'NETWORK_ERROR' };
  }
}
