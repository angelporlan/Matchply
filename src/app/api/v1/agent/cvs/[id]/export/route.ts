import { NextRequest } from 'next/server';
import { exportAgentCv } from '@/lib/agent-api/cv-pdf';
import { handleAgent } from '@/lib/agent-api/http';
import { createAuditLog } from '@/lib/audit';

export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  return handleAgent(req, 'cv:read', async (auth) => {
    const data = await exportAgentCv(auth, params.id);
    void createAuditLog('agent_cv_exported', auth.userId, auth.email, {
      cvId: data.cvId,
      exportId: data.exportId,
      pageCount: data.pageCount,
      byteSize: data.byteSize,
      apiKeyId: auth.tokenId,
    });
    return { data };
  });
}

export const dynamic = 'force-dynamic';
