import { comparisonLanguage, readChannel } from '@/lib/acquisition';
import { RateLimitError } from '@/lib/rate-limit';
import { checkProductIp, consumeProductSession, rateLimitResponse } from '@/lib/product-rate-limit';
import { NextResponse } from 'next/server';
import { getOrCreateGuestActor } from '@/lib/actor';

export async function GET(request: Request) {
  const limited = checkProductIp(request, 'guest'); if (limited) return limited;
  // Guest initialization always returns to the trial. Do not accept an external redirect.
  const redirectTo = '/try';

  // Esto crea el actor y setea la cookie correctamente en un Route Handler
  const actor = await getOrCreateGuestActor();
  try { consumeProductSession(actor.userId, 'guest'); }
  catch (error) { if (error instanceof RateLimitError) return rateLimitResponse(error); throw error; }

  // Redirigir de vuelta utilizando el host correcto para producción/desarrollo
  const host = request.headers.get('host') || 'matchply.com';
  const protocol = host.includes('localhost') || host.includes('127.0.0.1') ? 'http' : 'https';
  const redirectUrl = new URL(redirectTo, `${protocol}://${host}`);

  const params = new URL(request.url).searchParams;
  const via = params.getAll('via');
  const channel = via.length === 1 && readChannel(via[0]);
  if (channel) redirectUrl.searchParams.set('via', channel);
  const capture = params.getAll('capture');
  if (capture.length === 1 && comparisonLanguage(capture[0])) redirectUrl.searchParams.set('capture', capture[0]);
  return NextResponse.redirect(redirectUrl);
}
