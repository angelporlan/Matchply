import type { NextRequest } from 'next/server';
import { AgentApiError } from '@/lib/agent-api/errors';
import { handleAgent } from '@/lib/agent-api/http';
import { requireAgentScope } from '@/lib/api-key-auth';
import { applicationInsights } from '@/lib/application-insights';
import { InputSafetyError } from '@/lib/input-safety';
import { forYouSummary } from '@/lib/offer-radar/for-you';
import { requestRadar } from '@/lib/offer-radar/http';
import { readRadar } from '@/lib/offer-radar/store';
import { RadarError } from '@/lib/offer-radar/types';
import { RateLimitError } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

async function radarResponse(run: () => Promise<unknown>) {
  try { return { data: await run() }; }
  catch (error) {
    if (error instanceof RadarError) throw new AgentApiError(error.status, error.code, error.code);
    if (error instanceof RateLimitError) throw new AgentApiError(429, 'rate_limited', 'Espera y vuelve a intentarlo.', error.retryAfterSeconds);
    if (error instanceof InputSafetyError) throw new AgentApiError(error.status, 'invalid_body', error.message);
    throw error;
  }
}

export function GET(req: NextRequest) {
  return handleAgent(req, 'applications:read', auth => {
    const params = req.nextUrl.searchParams;
    if (params.has('forYou')) {
      requireAgentScope(auth, 'cv:read');
      requireAgentScope(auth, 'profile:read');
      return radarResponse(() => forYouSummary(auth.userId));
    }
    if (params.get('sort') === 'skills') requireAgentScope(auth, 'cv:read');
    return radarResponse(() => params.has('insights')
      ? applicationInsights(auth.userId, Number(params.get('insights')))
      : readRadar(auth.userId, params));
  }, { read: true });
}

export function POST(req: NextRequest) {
  return handleAgent(req, 'applications:write', async auth => {
    requireAgentScope(auth, 'applications:read');
    return radarResponse(() => requestRadar(req, auth.userId));
  });
}
