import { NextRequest } from 'next/server';
import { revalidatePath } from 'next/cache';
import { handleAgent, readAgentBody } from '@/lib/agent-api/http';
import { deleteAgentCv, getAgentCv, updateAgentCv } from '@/lib/agent-api/cvs';
import { requestsCvLayout } from '@/lib/agent-api/validate';
import { createAuditLog } from '@/lib/audit';

const CV_MAX_BYTES = 450_000;

type Context = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, props: Context) {
  const params = await props.params;
  return handleAgent(req, 'cv:read', async (auth) => {
    const data = await getAgentCv(auth.userId, params.id);
    return { data };
  }, { read: true });
}

export async function PUT(req: NextRequest, props: Context) {
  const params = await props.params;
  return handleAgent(req, 'cv:write', async (auth) => {
    const body = await readAgentBody(req, CV_MAX_BYTES);
    const pdf = requestsCvLayout(req.nextUrl.searchParams, body) ? await import('@/lib/agent-api/cv-pdf') : null;
    pdf?.consumeAgentPdfRateLimit(auth.userId);
    const updated = await updateAgentCv(auth, params.id, body);
    await createAuditLog('agent_cv_updated', auth.userId, auth.email, {
      cvId: updated.id,
      updatedFields: updated.updatedFields,
      apiKeyId: auth.tokenId,
    });
    const layout = pdf ? await pdf.getAgentCvLayout(auth, updated.id) : {};
    return {
      data: {
        id: updated.id,
        title: updated.title,
        isBase: updated.isBase,
        isPrincipal: updated.isPrincipal,
        ...layout,
      },
    };
  });
}

export async function DELETE(req: NextRequest, props: Context) {
  const params = await props.params;
  return handleAgent(req, 'cv:write', async (auth) => {
    const data = await deleteAgentCv(auth.userId, params.id);
    revalidatePath('/dashboard');
    void createAuditLog('agent_cv_deleted', auth.userId, auth.email, {
      cvId: data.id,
      apiKeyId: auth.tokenId,
    });
    return { data };
  });
}

export const dynamic = 'force-dynamic';
