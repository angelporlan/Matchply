import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { validRequestId } from '@/lib/request-id';
import { diagnosticRoute } from '@/lib/diagnostics-schema';
import { isUmamiCollectionEnabled } from '@/lib/flags';
import { isUmamiDoNotTrack } from '@/lib/umami';
import { COMPARISON_PATHS, comparisonLanguage } from '@/lib/acquisition';
import {
  LANDING_EXPERIMENT_COOKIE_NAME,
  LANDING_EXPERIMENT_HEADER_NAME,
  LANDING_EXPERIMENT_MAX_AGE,
  chooseLandingVariant,
  hasAuthSessionCookie,
  isLandingPrefetch,
  parseLandingExperimentValue,
  serializeLandingExperimentVariant,
} from '@/lib/landing-experiment';

export async function middleware(request: NextRequest) {
  const digest = process.env.MATCHPLY_GATE_DIGEST;
  if (digest) {
    const authorization = request.headers.get('authorization') || '';
    const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(authorization));
    const actual = Array.from(new Uint8Array(bytes), n => n.toString(16).padStart(2, '0')).join('');
    if (!authorization.startsWith('Basic ') || actual !== digest) {
      return new NextResponse('Private Matchply preview', {
        status: 401,
        headers: {
          'WWW-Authenticate': 'Basic realm="Matchply preview"',
          'Cache-Control': 'private, no-store',
          'X-Robots-Tag': 'noindex, nofollow',
        },
      });
    }
  }
  const requestId = validRequestId(request.headers.get('x-request-id')) || crypto.randomUUID();
  const requestHeaders = new Headers(request.headers);
  if (digest) requestHeaders.delete('authorization');
  requestHeaders.set('x-request-id', requestId);
  requestHeaders.set('x-matchply-route', diagnosticRoute(request.nextUrl.pathname));
  requestHeaders.delete('x-matchply-blog-language');
  const blogLocale = request.nextUrl.pathname.match(/^\/blog\/(es|en)(?:\/|$)/)?.[1];
  const path = request.nextUrl.pathname;
  const publicLocale = path === COMPARISON_PATHS.es ? 'es' : path === COMPARISON_PATHS.en ? 'en'
    : path === '/try' ? comparisonLanguage(request.nextUrl.searchParams.get('capture')) : blogLocale;
  if (publicLocale) requestHeaders.set('x-matchply-blog-language', publicLocale);
  // Never trust a visitor-supplied experiment assignment.
  requestHeaders.delete(LANDING_EXPERIMENT_HEADER_NAME);

  let newAssignment: string | null = null;
  const canAssign = request.nextUrl.pathname === '/' && request.method === 'GET'
    && isUmamiCollectionEnabled() && Boolean(process.env.NEXT_PUBLIC_UMAMI_SCRIPT_URL)
    && !isUmamiDoNotTrack(request.headers.get('dnt')) && !isLandingPrefetch(request.headers)
    && !request.cookies.has('mp_support');
  if (canAssign) {
    const existing = parseLandingExperimentValue(request.cookies.get(LANDING_EXPERIMENT_COOKIE_NAME)?.value);
    // Guests use matchply_guest, independently of Auth.js account sessions.
    // Registered participants keep their assignment; SSR excludes admin accounts.
    if (existing || !hasAuthSessionCookie(request.cookies.getAll())) {
      const variant = existing || chooseLandingVariant(crypto.getRandomValues(new Uint32Array(1))[0] / 0x100000000);
      const value = serializeLandingExperimentVariant(variant);
      requestHeaders.set(LANDING_EXPERIMENT_HEADER_NAME, value);
      if (!existing) newAssignment = value;
    }
  }

  const response = NextResponse.next({
    request: { headers: requestHeaders },
  });
  if (digest) {
    response.headers.set('X-Robots-Tag', 'noindex, nofollow');
    response.headers.set('Cache-Control', 'private, no-store');
  }
  response.headers.set('x-request-id', requestId);
  if (newAssignment) {
    response.cookies.set(LANDING_EXPERIMENT_COOKIE_NAME, newAssignment, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: LANDING_EXPERIMENT_MAX_AGE,
    });
  }
  return response;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|assets/).*)'],
};
