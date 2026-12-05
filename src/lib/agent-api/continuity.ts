import { and, eq } from 'drizzle-orm';
import { db } from '@/db';
import { jobOffers } from '@/db/schema';
import { AgentApiError } from '@/lib/agent-api/errors';
import { asRecord, assertResourceId, isUuid, parseAgentStatus, parseFollowupValue, parseNextAction } from '@/lib/agent-api/validate';
import { normalizeStatus } from '@/lib/application-service';
import {
  APPLICATION_COMMAND_ACTIONS,
  APPLICATION_TIMELINE_MAX_PAGE,
  applicationTimeline,
  applyApplicationCommand,
  type ApplicationCommand,
} from '@/lib/application-continuity';

const APPLICATION_NOT_FOUND = 'No se ha encontrado la candidatura.';
const commandErrors = new Map<string, [status: number, message: string]>([
  ['INVALID_COMMAND', [400, 'La acción indicada no es válida.']],
  ['INVALID_ID', [400, 'El identificador de candidatura, comando o exportación no es válido.']],
  ['NOT_FOUND', [404, APPLICATION_NOT_FOUND]],
  ['COMMAND_CONFLICT', [409, 'El identificador del comando ya se usó con otros datos.']],
  ['FOLLOWUP_CONFLICT', [409, 'El seguimiento cambió. Consulta la candidatura y vuelve a intentarlo con la versión actual.']],
  ['FOLLOWUP_VERSION_REQUIRED', [400, 'Indica la versión actual del seguimiento en version.']],
  ['ACTION_CLOSED', [409, 'La candidatura está cerrada y no admite programar o aplazar seguimientos.']],
  ['DATE_REQUIRED', [400, 'Indica una fecha para programar el seguimiento. Para aplazarlo, debe haber una fecha previa.']],
  ['NO_PENDING_ACTION', [409, 'No hay ningún seguimiento pendiente que completar.']],
  ['INVALID_EXPORT_ACTION', [400, 'Solo la acción sent admite asociar una exportación.']],
  ['EXPORT_NOT_AVAILABLE', [404, 'No se ha encontrado la exportación o ha caducado.']],
]);

export function agentApplicationCommandError(error: unknown) {
  if (error instanceof Error) {
    const mapped = commandErrors.get(error.message);
    if (mapped) return new AgentApiError(mapped[0], error.message.toLowerCase(), mapped[1]);
  }
  return error;
}

function parseCommandId(value: unknown, field: 'exportId' | 'commandId') {
  if (typeof value !== 'string' || !isUuid(value)) {
    throw new AgentApiError(400, 'invalid_id', `El valor de ${field} debe ser un UUID válido.`);
  }
  return value;
}

export function parseApplicationCommand(body: unknown) {
  const record = asRecord(body);
  const action = APPLICATION_COMMAND_ACTIONS.find(value => value === record.action);
  if (!action) throw agentApplicationCommandError(new Error('INVALID_COMMAND'));

  const command: ApplicationCommand & { action: typeof action } = { action };
  if ('status' in record) command.status = parseAgentStatus(record.status);
  if ('nextFollowupDate' in record) command.nextFollowupDate = parseFollowupValue(record.nextFollowupDate);
  if ('nextAction' in record) {
    command.nextAction = parseNextAction(record.nextAction);
    if (command.nextAction?.includes('\0')) throw new AgentApiError(400, 'invalid_next_action', 'La próxima acción no es válida.');
  }
  if ('version' in record) {
    if (typeof record.version !== 'number' || !Number.isSafeInteger(record.version) || record.version < 0) {
      throw new AgentApiError(400, 'invalid_version', 'La versión del seguimiento debe ser un entero no negativo.');
    }
    command.version = record.version;
  }
  if ('exportId' in record) command.exportId = record.exportId === null ? null : parseCommandId(record.exportId, 'exportId');
  if ('commandId' in record) command.commandId = parseCommandId(record.commandId, 'commandId');
  return command;
}

export async function runAgentApplicationCommand(userId: string, offerId: string, command: ReturnType<typeof parseApplicationCommand>) {
  try {
    const { id, status, nextFollowupDate, nextAction, followupVersion } = await db.transaction(tx => (
      applyApplicationCommand(tx, userId, offerId, { ...command, source: 'agent_api' })
    ));
    return { id, status: normalizeStatus(status), nextFollowupDate, nextAction, followupVersion };
  } catch (error) {
    throw agentApplicationCommandError(error);
  }
}

export function parseApplicationTimelinePage(value: string | null) {
  if (value === null) return 0;
  const page = Number(value);
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(page) || page > APPLICATION_TIMELINE_MAX_PAGE) {
    throw new AgentApiError(400, 'invalid_page', 'La página no es válida.');
  }
  return page;
}

export async function getAgentApplicationTimeline(userId: string, offerId: string, page: number) {
  assertResourceId(offerId, APPLICATION_NOT_FOUND);
  const [offer] = await db.select({ id: jobOffers.id }).from(jobOffers)
    .where(and(eq(jobOffers.id, offerId), eq(jobOffers.userId, userId))).limit(1);
  if (!offer) throw new AgentApiError(404, 'not_found', APPLICATION_NOT_FOUND);
  return applicationTimeline(userId, offer.id, page);
}
