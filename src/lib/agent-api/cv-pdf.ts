import { and, eq } from 'drizzle-orm';
import { db } from '@/db';
import { cvs } from '@/db/schema';
import { AgentApiError } from '@/lib/agent-api/errors';
import { assertResourceId } from '@/lib/agent-api/validate';
import type { AgentPrincipal } from '@/lib/api-key-auth';
import { getOwnedPdfExport, pdfExportResponse, storePdfExport } from '@/lib/cv-export';
import { consumePdfRateLimit, pdfCvColumns, renderStoredCvPdf } from '@/lib/cv-pdf';
import { log } from '@/lib/logger';
import { countPdfPages } from '@/lib/pdf-pages';
import { RateLimitError } from '@/lib/rate-limit';
import { UsageError } from '@/lib/usage';
import { pdfDownloadFilename } from '@/lib/user-name';

const CV_NOT_FOUND = 'No se ha encontrado el currículum.';
const EXPORT_NOT_FOUND = 'No se ha encontrado la exportación o ha caducado.';

export function consumeAgentPdfRateLimit(userId: string) {
  try {
    consumePdfRateLimit(userId);
  } catch (error) {
    if (error instanceof RateLimitError) {
      throw new AgentApiError(429, 'rate_limited', 'Demasiadas peticiones de PDF.', error.retryAfterSeconds);
    }
    throw error;
  }
}

async function renderAgentCv(auth: AgentPrincipal, cvId: string) {
  assertResourceId(cvId, CV_NOT_FOUND);
  const [cv] = await db.select(pdfCvColumns).from(cvs)
    .where(and(eq(cvs.id, cvId), eq(cvs.userId, auth.userId))).limit(1);
  if (!cv) throw new AgentApiError(404, 'not_found', CV_NOT_FOUND);
  try {
    const { buffer, pageBreaks } = await renderStoredCvPdf(cv, auth.subscriptionStatus, auth.isGuest);
    return { buffer, pageBreaks, pageCount: countPdfPages(buffer), cvId: cv.id };
  } catch (error) {
    if (error instanceof UsageError && error.code === 'CV_NOT_FOUND') {
      throw new AgentApiError(404, 'not_found', CV_NOT_FOUND);
    }
    throw error;
  }
}

export async function getAgentCvLayout(auth: AgentPrincipal, cvId: string) {
  try {
    const { pageCount, pageBreaks } = await renderAgentCv(auth, cvId);
    return { pageCount, pageBreaks };
  } catch (error) {
    // The CV write has already committed. A layout failure must not make it look like the write failed.
    log({ event: 'agent_cv_layout_failed', level: 'warn', userId: auth.userId, cvId, error });
    return { layoutUnavailable: true };
  }
}

export async function exportAgentCv(auth: AgentPrincipal, id: string) {
  consumeAgentPdfRateLimit(auth.userId);
  const { buffer, cvId, pageCount, pageBreaks } = await renderAgentCv(auth, id);
  try {
    const { id: exportId, filename } = await storePdfExport({
      userId: auth.userId,
      cvId,
      buffer,
      filename: pdfDownloadFilename(auth.name),
      pages: pageCount,
    }, { includeFilename: true });
    return { exportId, cvId, filename, pageCount, pageBreaks, byteSize: buffer.length, downloadPath: `/api/v1/agent/exports/${exportId}` };
  } catch (error) {
    if (error instanceof Error && error.message === 'EXPORT_SOURCE_UNAVAILABLE') {
      throw new AgentApiError(404, 'not_found', CV_NOT_FOUND);
    }
    throw error;
  }
}

export async function downloadAgentCvExport(userId: string, exportId: string) {
  assertResourceId(exportId, EXPORT_NOT_FOUND);
  const document = await getOwnedPdfExport(userId, exportId);
  if (!document) throw new AgentApiError(404, 'not_found', EXPORT_NOT_FOUND);
  return pdfExportResponse(document);
}
