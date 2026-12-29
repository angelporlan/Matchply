import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { db } from '@/db';
import { cvExports, applicationEvents } from '@/db/schema';
import { getOwnedPdfExport, pdfExportResponse } from '@/lib/cv-export';
import { requireProductContext } from '@/lib/request-context';
import { log } from '@/lib/logger';

export async function GET(_request: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const ctx = await requireProductContext({ allowGuest: true });
    if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(params.id)) return new Response(null, { status: 404 });
    const document = await getOwnedPdfExport(ctx.effectiveUser!.id, params.id);
    if (!document) return new Response(null, { status: 404 });
    try {
      const [submission] = await db.select({ offerId: applicationEvents.offerId }).from(applicationEvents).where(and(eq(applicationEvents.userId, ctx.effectiveUser!.id), eq(applicationEvents.exportId, params.id), eq(applicationEvents.kind, 'sent'))).limit(1);
      if (submission) await db.insert(applicationEvents).values({ userId: ctx.effectiveUser!.id, offerId: submission.offerId, kind: 'document_viewed', commandId: randomUUID(), inputHash: params.id });
    } catch { log({ event: 'cv_export_view_measurement_failed', level: 'warn' }); }
    return pdfExportResponse(document);
  } catch (error) { log({ event: 'cv_export_read_failed', level: 'warn', error }); return new Response(null, { status: 403 }); }
}
export async function DELETE(_request: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const ctx = await requireProductContext({ allowGuest: true });
    if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(params.id)) return new Response(null, { status: 404 });
    const deleted = await db.delete(cvExports).where(and(eq(cvExports.id, params.id), eq(cvExports.userId, ctx.effectiveUser!.id))).returning({ id: cvExports.id });
    return new Response(null, { status: deleted.length ? 204 : 404 });
  } catch (error) { log({ event: 'cv_export_delete_failed', level: 'warn', error }); return new Response(null, { status: 403 }); }
}
