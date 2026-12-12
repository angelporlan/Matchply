import { createHash } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import { db } from '@/db';
import { cvExports, cvExportData, cvs } from '@/db/schema';
import { lockCvUser } from '@/lib/cv-access';
import { assertUsagePublication } from '@/lib/ai-cv-publication';

type PdfExportInput = { userId: string; cvId: string; buffer: Buffer; filename: string; pages: number; operationId?: string; optimizationId?: string; modeId?: string };
const exportMetadataColumns = { id: cvExports.id, filename: cvExports.filename };
// Drizzle stores Date values in this timestamp column as UTC without a time zone.
const utcNow = sql`(now() at time zone 'UTC')`;
export const availablePdfExport = sql`(${cvExports.expiresAt} is null or ${cvExports.expiresAt} > ${utcNow})`;

export function storePdfExport(input: PdfExportInput): Promise<string>;
export function storePdfExport(input: PdfExportInput, options: { includeFilename: true }): Promise<{ id: string; filename: string }>;
export async function storePdfExport(input: PdfExportInput, options?: { includeFilename: true }) {
  const saved = await db.transaction(async tx => {
    await lockCvUser(tx, input.userId);
    const ownerId = input.operationId ? await assertUsagePublication(tx, input.userId, input.operationId) : input.userId;
    const [cv] = await tx.select({ id: cvs.id }).from(cvs).where(and(eq(cvs.id, input.cvId), eq(cvs.userId, ownerId)));
    if (!cv) throw new Error('EXPORT_SOURCE_UNAVAILABLE');
    const hash = createHash('sha256').update(input.buffer).digest('hex');
    const [existing] = await tx.select(exportMetadataColumns).from(cvExports).where(and(eq(cvExports.userId, ownerId), eq(cvExports.hash, hash), availablePdfExport)).limit(1);
    if (existing) return existing;
    const provenance = { cvId: cv.id, ...(input.optimizationId ? { optimizationId: input.optimizationId } : {}), ...(input.modeId ? { modeId: input.modeId } : {}) };
    const [document] = await tx.insert(cvExports).values({ userId: ownerId, cvId: cv.id, provenance, hash, filename: input.filename, byteSize: input.buffer.length, pages: input.pages, expiresAt: new Date(Date.now() + 30 * 86400000) }).returning(exportMetadataColumns);
    await tx.insert(cvExportData).values({ exportId: document.id, bytes: input.buffer.toString('base64') });
    return document;
  });
  return options?.includeFilename ? saved : saved.id;
}

export async function getOwnedPdfExport(userId: string, exportId: string) {
  const [document] = await db.select({ filename: cvExports.filename, bytes: cvExportData.bytes }).from(cvExports)
    .innerJoin(cvExportData, eq(cvExports.id, cvExportData.exportId))
    .where(and(eq(cvExports.id, exportId), eq(cvExports.userId, userId), availablePdfExport));
  return document;
}

export function pdfExportResponse(document: { filename: string; bytes: string }) {
  const filename = encodeURIComponent(document.filename).replace(/['()*]/g, character => (
    `%${character.charCodeAt(0).toString(16).toUpperCase()}`
  ));
  return new Response(new Uint8Array(Buffer.from(document.bytes, 'base64')), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename*=UTF-8''${filename}`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

/** Bounded maintenance; confirmed exports live while at least one submission references them. */
export async function cleanupPdfExports() {
  const result = await db.execute(sql`delete from cv_export where id in (
    select e.id from cv_export e where
      (e."expiresAt" is not null and e."expiresAt" <= ${utcNow})
      or (e."expiresAt" is null and not exists (select 1 from application_event a where a."exportId" = e.id))
    order by e."createdAt" limit 100
  ) returning id`);
  return result.rows.length;
}
