import { createHash } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/db';
import { jobOffers } from '@/db/schema';
import { aiUsageErrorResponse } from '@/lib/ai-usage-http';
import { consumePdfRateLimit } from '@/lib/cv-pdf';
import { log } from '@/lib/logger';
import { renderCachedPdf } from '@/lib/pdf-cache';
import { countPdfPages } from '@/lib/pdf-pages';
import { renderPdf } from '@/lib/pdf-render';
import { requireProductContext } from '@/lib/request-context';

export const dynamic = 'force-dynamic';
const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireProductContext({ allowGuest: true, feature: 'applications' });
    const owner = ctx.effectiveUser!.id;
    consumePdfRateLimit(owner);
    const id = req.nextUrl.searchParams.get('offerId') ?? '';
    const version = req.nextUrl.searchParams.get('version') ?? '';
    if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id) || !/^[a-f0-9]{64}$/.test(version)) {
      return NextResponse.json({ code: 'INVALID_INPUT' }, { status: 400, headers });
    }
    const [offer] = await db.select({ text: jobOffers.coverLetter }).from(jobOffers)
      .where(and(eq(jobOffers.userId, owner), eq(jobOffers.id, id))).limit(1);
    if (!offer?.text?.trim()) return NextResponse.json({ code: 'OFFER_NOT_FOUND' }, { status: 404, headers });
    const text = offer.text;
    // Do not download a different version from the one visible in this tab.
    if (text.length > 64_000 || createHash('sha256').update(id + '\n' + text).digest('hex') !== version) {
      return NextResponse.json({ code: 'FORM_CHANGED' }, { status: 409, headers });
    }
    const key = createHash('sha256').update('letter-v1/' + owner + '/' + version).digest('hex');
    const { buffer } = await renderCachedPdf(key, () => renderPdf(text, { documentKind: 'cover-letter' }));
    return new Response(new Uint8Array(buffer), { headers: {
      ...headers, 'Content-Type': 'application/pdf', 'Content-Disposition': 'attachment; filename="Cover-letter.pdf"',
      'X-Pdf-Pages': String(countPdfPages(buffer)),
    } });
  } catch (error) {
    const known = aiUsageErrorResponse(error);
    if (known) return known;
    log({ event: 'cover_letter_render_failed', level: 'error' });
    return NextResponse.json({ code: 'PDF_DOWNLOAD_FAILED' }, { status: 500, headers });
  }
}
