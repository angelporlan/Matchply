import { clientIpKey } from '@/lib/client-ip';
import { checkProductIp, consumeProductSession, rateLimitResponse } from '@/lib/product-rate-limit';
import { publicErrorBody } from '@/lib/public-errors';
import { NextResponse } from 'next/server';
import { getActor, type RequestActor } from '@/lib/actor';
import { requireUserFeature } from '@/lib/permissions';
import { discoveryIdentity, existingOfferKeys } from '@/lib/offer-import/identity';
import { normalizePastedOfferUrl } from '@/lib/offer-import/types';
import { readPublicPosting } from '@/lib/offer-import/quick-read';
import { assertPublicOfferUrl } from '@/lib/offer-import/public-page';
import { enqueueImportOfferJob } from '@/lib/ai-jobs/queue';
import { consumeRateLimit, RateLimitError } from '@/lib/rate-limit';
import { log } from '@/lib/logger';
import { aiUsageErrorResponse } from '@/lib/ai-usage-http';
import { AccountSuspendedError, ActorEpochMismatchError, ImpersonationEndedError, SupportActionBlockedError } from '@/lib/request-errors';

export const runtime = 'nodejs';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(req: Request) {
  const limited = checkProductIp(req, 'offerImport'); if (limited) return limited;
  let actor: RequestActor | null;
  try { actor = await getActor({ allowGuest: true }); }
  catch (error) {
    if (error instanceof AccountSuspendedError || error instanceof ActorEpochMismatchError ||
        error instanceof ImpersonationEndedError || error instanceof SupportActionBlockedError) {
      return NextResponse.json({ error: error.code }, { status: error.status });
    }
    log({ event: 'offer_import_actor_unavailable', level: 'error' });
    return NextResponse.json({ error: 'OFFER_IMPORT_UNAVAILABLE' }, { status: 503 });
  }
  if (!actor) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  try { consumeProductSession(actor.userId, 'offerImport'); }
  catch (error) { if (error instanceof RateLimitError) return rateLimitResponse(error); throw error; }
  // Cookie-authenticated requests must originate from this site.
  const origin = req.headers.get('origin');
  const requestUrl = new URL(req.url);
  const forwardedProtocol = req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim();
  const protocol = ['http', 'https'].includes(forwardedProtocol || '') ? forwardedProtocol : requestUrl.protocol.slice(0, -1);
  let expectedOrigin: string;
  const host = req.headers.get('x-forwarded-host')?.split(',')[0]?.trim() || req.headers.get('host') || requestUrl.host;
  try { expectedOrigin = new URL(`${protocol}://${host}`).origin; }
  catch { return NextResponse.json({ error: 'Forbidden' }, { status: 403 }); }
  if (origin && origin !== expectedOrigin) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  const body = await req.json().catch(() => null);
  if (!body || typeof body.url !== 'string' || body.url.length > 2_000 ||
      typeof body.requestId !== 'string' || !UUID.test(body.requestId)) {
    return NextResponse.json({ error: 'OFFER_URL_INVALID' }, { status: 400 });
  }
  let url: string;
  try { url = assertPublicOfferUrl(normalizePastedOfferUrl(body.url)).toString(); }
  catch { return NextResponse.json({ error: 'OFFER_URL_INVALID' }, { status: 400 }); }
  try {
    if (actor.kind === 'guest') {
      // The edge proxy supplies real-ip or appends the connecting client to the chain.
      const ip = clientIpKey(req);
      consumeRateLimit(`ai:offer-import-ip:${ip}`, 8, 10 * 60_000);
    }
    if (body.capture === true || body.preview === true) {
      const headers = { 'Cache-Control': 'no-store' };
      if (body.capture === true) {
        await requireUserFeature(actor.userId, 'applications');
        const existing = await existingOfferKeys(actor.userId, [{ url }]);
        const offerId = existing.get(discoveryIdentity(url));
        if (offerId) return NextResponse.json({ offerId }, { headers });
      }
      try {
        const offer = await readPublicPosting(url, req.signal);
        if (offer) return NextResponse.json({ offer }, { headers });
      } catch (error) {
        if (error instanceof Error && error.message === 'OFFER_EXPIRED') return NextResponse.json({ code: 'OFFER_EXPIRED' }, { status: 422, headers });
        if (error instanceof Error && ['OFFER_URL_BLOCKED', 'OFFER_URL_INVALID', 'OFFER_PORTAL_BLOCKED'].includes(error.message)) {
          return NextResponse.json({ code: 'OFFER_PORTAL_BLOCKED' }, { status: 422, headers });
        }
        // An unavailable or unstructured public page can still use the existing queued import.
      }
      if (req.signal.aborted) return new NextResponse(null, { status: 408 });
    }
    const job = await enqueueImportOfferJob(actor.userId, { url, requestId: body.requestId }, actor.realUserId);
    return NextResponse.json({ jobId: job.id }, { status: 202, headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    const usageError = aiUsageErrorResponse(error); if (usageError) return usageError;
    if (error instanceof RateLimitError) return NextResponse.json({ error: 'OFFER_RATE_LIMITED' }, { status: 429 });
    if (error instanceof Error && error.message === 'OFFER_REQUEST_CONFLICT') return NextResponse.json(publicErrorBody(error), { status: 409 });
    log({ event: 'offer_import_enqueue_failed', level: 'error', userId: actor.userId });
    return NextResponse.json({ error: 'OFFER_IMPORT_UNAVAILABLE' }, { status: 503 });
  }
}
