import { NextRequest, NextResponse } from 'next/server';
import { getActor } from '@/lib/actor';
import { aiUsageErrorResponse } from '@/lib/ai-usage-http';
import { inputSafetyResponse } from '@/lib/input-safety';
import { log } from '@/lib/logger';
import { requestRadar } from '@/lib/offer-radar/http';
import { previewResult } from '@/lib/offer-radar/preview';
import { readRadar } from '@/lib/offer-radar/store';
import { RadarError } from '@/lib/offer-radar/types';
import { checkProductIp } from '@/lib/product-rate-limit';

export const dynamic = 'force-dynamic';
const headers = { 'Cache-Control': 'no-store' };
const failure = (code: string, status: number) => NextResponse.json({ code, error: code }, { status, headers });

function handleFailure(error: unknown) {
  if (error instanceof RadarError) return failure(error.code, error.status);
  const response = aiUsageErrorResponse(error) || inputSafetyResponse(error);
  if (response) return response;
  log({ event: 'offer_radar_request_failed', level: 'error', cause: error instanceof Error ? error.name : 'unknown' });
  return failure('RADAR_UNAVAILABLE', 503);
}

export async function GET(req: NextRequest) {
  try {
    const actor = await getActor({ allowGuest: true });
    if (!actor) return failure('UNAUTHORIZED', 401);
    return NextResponse.json(await readRadar(actor.userId, req.nextUrl.searchParams, true), { headers });
  } catch (error) { return handleFailure(error); }
}

export async function POST(req: NextRequest) {
  const limited = checkProductIp(req, 'radarEdit');
  if (limited) return limited;
  try {
    const actor = await getActor({ allowGuest: true });
    if (!actor) return failure('UNAUTHORIZED', 401);
    const origin = req.headers.get('origin');
    const forwarded = req.headers.get('x-forwarded-proto')?.split(',')[0].trim();
    const protocol = forwarded === 'https' || forwarded === 'http' ? forwarded : req.nextUrl.protocol.slice(0, -1);
    const host = req.headers.get('x-forwarded-host')?.split(',')[0].trim() || req.headers.get('host') || req.nextUrl.host;
    if (origin && origin !== new URL(`${protocol}://${host}`).origin) return failure('FORBIDDEN', 403);
    if (!/^application\/json(?:\s*;|$)/i.test(req.headers.get('content-type') || '')) return failure('RADAR_INVALID', 415);
    const result = await requestRadar(req, actor.userId, actor.realUserId, actor.kind === 'guest', previewResult);
    return NextResponse.json(result, { headers, status: 'status' in result && result.status !== 'completed' ? 202 : 200 });
  } catch (error) { return handleFailure(error); }
}
