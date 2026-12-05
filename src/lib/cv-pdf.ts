import { cvs } from '@/db/schema';
import { resolveCvPhoto } from '@/lib/cv-photo';
import { pdfCacheKey, renderCachedPdf } from '@/lib/pdf-cache';
import { renderPdf } from '@/lib/pdf-render';
import { consumeRateLimit } from '@/lib/rate-limit';
import { getAllowedCvTemplate } from '@/lib/subscription';

export const pdfCvColumns = {
  id: cvs.id,
  userId: cvs.userId,
  title: cvs.title,
  content: cvs.content,
  templateName: cvs.templateName,
  accentColor: cvs.accentColor,
  fontFamily: cvs.fontFamily,
  pageMargin: cvs.pageMargin,
  scale: cvs.scale,
  showPhoto: cvs.showPhoto,
};

export type PdfOptions = {
  template: string;
  accentColor: string | null;
  fontFamily: string;
  pageMargin: number;
  fontSize: number;
  showIcons: boolean;
  photo?: { bytes: string; hash: string };
};

export function consumePdfRateLimit(userId: string) {
  consumeRateLimit(`pdf:${userId}`, 60, 60_000);
}

export async function renderCachedCvPdf(content: string, options: PdfOptions) {
  const cacheKey = pdfCacheKey({
    content,
    template: options.template,
    accentColor: options.accentColor,
    fontFamily: options.fontFamily,
    pageMargin: options.pageMargin,
    fontSize: options.fontSize,
    ...(options.photo ? { photoHash: options.photo.hash } : {}),
  });
  const rendered = await renderCachedPdf(cacheKey, () => renderPdf(content, options));
  return { ...rendered, cacheKey };
}

export async function renderStoredCvPdf(
  cv: Pick<typeof cvs.$inferSelect, keyof typeof pdfCvColumns>,
  subscriptionStatus: string,
  isGuest: boolean,
) {
  const rendered = await renderCachedCvPdf(cv.content, {
    template: getAllowedCvTemplate(subscriptionStatus, cv.templateName, { isGuest }),
    accentColor: cv.accentColor || '#1a5f7a',
    fontFamily: cv.fontFamily || 'helvetica',
    pageMargin: cv.pageMargin ?? 36,
    fontSize: (cv.scale ?? 1) * 12.5,
    showIcons: true,
    ...(cv.showPhoto ? { photo: await resolveCvPhoto(cv.userId, cv.id) ?? undefined } : {}),
  });
  if (rendered.buffer.subarray(0, 5).toString('ascii') !== '%PDF-') {
    throw new Error('PDF generation did not produce a usable document');
  }
  return rendered;
}
