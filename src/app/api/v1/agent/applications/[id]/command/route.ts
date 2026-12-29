import { revalidatePath } from 'next/cache';
import { NextRequest } from 'next/server';
import { parseApplicationCommand, runAgentApplicationCommand } from '@/lib/agent-api/continuity';
import { handleAgent, readAgentBody } from '@/lib/agent-api/http';
import { createAuditLog } from '@/lib/audit';

const COMMAND_MAX_BYTES = 16_000;

export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  return handleAgent(req, 'applications:write', async (auth) => {
    const command = parseApplicationCommand(await readAgentBody(req, COMMAND_MAX_BYTES));
    const data = await runAgentApplicationCommand(auth.userId, params.id, command);
    revalidatePath('/dashboard/applications');
    revalidatePath(`/dashboard/applications/offer/${data.id}`);
    void createAuditLog('agent_application_command', auth.userId, auth.email, {
      offerId: data.id,
      action: command.action,
      status: data.status,
      commandId: command.commandId,
      exportId: command.exportId,
      apiKeyId: auth.tokenId,
    });
    return { data };
  });
}

export const dynamic = 'force-dynamic';
