import { NextRequest } from 'next/server';
import { downloadAgentCvExport } from '@/lib/agent-api/cv-pdf';
import { handleAgent } from '@/lib/agent-api/http';

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  return handleAgent(req, 'cv:read', (auth) => downloadAgentCvExport(auth.userId, params.id), { read: true });
}

export const dynamic = 'force-dynamic';
