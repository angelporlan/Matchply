import { NextRequest } from 'next/server';
import { downloadAgentCvExport } from '@/lib/agent-api/cv-pdf';
import { handleAgent } from '@/lib/agent-api/http';

export async function GET(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  return handleAgent(req, 'cv:read', (auth) => downloadAgentCvExport(auth.userId, params.id), { read: true });
}

export const dynamic = 'force-dynamic';
