import { NextRequest } from 'next/server';
import { getAgentApplicationTimeline, parseApplicationTimelinePage } from '@/lib/agent-api/continuity';
import { handleAgent } from '@/lib/agent-api/http';

export async function GET(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  return handleAgent(req, 'applications:read', async (auth) => {
    const page = parseApplicationTimelinePage(req.nextUrl.searchParams.get('page'));
    return { data: await getAgentApplicationTimeline(auth.userId, params.id, page) };
  }, { read: true });
}

export const dynamic = 'force-dynamic';
