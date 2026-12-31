import PDFDocument from 'pdfkit';
import path from 'path';
import { readFileSync } from 'fs';
import { cleanMarkdownInline, parseCvDocument, type CVContent, type ContactInfo, type Entry, type Section } from '@/lib/cv-document';
import {
  CV_METRICS,
  CV_PHOTO,
  SVG_ICONS,
  contentWidthPt,
  entryHeaderColumns,
  getFontScale,
  getIconType,
  isSkillsSection,
  sanitizePdfText,
  scaleLayout,
  wrapPhotoContactItems,
} from '@/lib/cv-layout';

export type { CVContent, ContactInfo, Entry, Section };

// Márgenes predeterminados
const PAGE_MARGIN = 36;
const COLORS = {
  text: '#000000',
  muted: '#555555',
  accent: '#000000',
  rule: '#000000'
};

interface FontSet {
  regular: string;
  bold: string;
  italic: string;
  boldItalic: string;
}

const FONT_FAMILIES: Record<string, FontSet> = {
  helvetica: { regular: 'Custom-Helvetica', bold: 'Custom-Helvetica-Bold', italic: 'Custom-Helvetica-Oblique', boldItalic: 'Custom-Helvetica-BoldOblique' },
  times: { regular: 'Custom-Times-Roman', bold: 'Custom-Times-Bold', italic: 'Custom-Times-Italic', boldItalic: 'Custom-Times-BoldItalic' },
  courier: { regular: 'Custom-Courier', bold: 'Custom-Courier-Bold', italic: 'Custom-Courier-Oblique', boldItalic: 'Custom-Courier-BoldOblique' }
};

// PDFKit font name -> TTF file (Liberation metrics-compatible with Helvetica/Times/Courier).
const FONT_FILES: Record<string, string> = {
  'Custom-Helvetica': 'LiberationSans-Regular.ttf',
  'Custom-Helvetica-Bold': 'LiberationSans-Bold.ttf',
  'Custom-Helvetica-Oblique': 'LiberationSans-Italic.ttf',
  'Custom-Helvetica-BoldOblique': 'LiberationSans-BoldItalic.ttf',
  'Custom-Times-Roman': 'LiberationSerif-Regular.ttf',
  'Custom-Times-Bold': 'LiberationSerif-Bold.ttf',
  'Custom-Times-Italic': 'LiberationSerif-Italic.ttf',
  'Custom-Times-BoldItalic': 'LiberationSerif-BoldItalic.ttf',
  'Custom-Courier': 'LiberationMono-Regular.ttf',
  'Custom-Courier-Bold': 'LiberationMono-Bold.ttf',
  'Custom-Courier-Oblique': 'LiberationMono-Italic.ttf',
  'Custom-Courier-BoldOblique': 'LiberationMono-BoldItalic.ttf',
};

const FONTS_DIR = process.env.PDF_FONTS_DIR || path.join(process.cwd(), 'src/assets/fonts');
const fontBufferCache = new Map<string, Buffer>();

function getFontBuffer(fontName: string): Buffer {
  const cached = fontBufferCache.get(fontName);
  if (cached) return cached;
  const file = FONT_FILES[fontName];
  if (!file) throw new Error(`Unknown PDF font: ${fontName}`);
  const buffer = readFileSync(path.join(FONTS_DIR, file));
  fontBufferCache.set(fontName, buffer);
  return buffer;
}

function registerFontFamily(doc: PDFKit.PDFDocument, family: FontSet) {
  for (const fontName of [family.regular, family.bold, family.italic, family.boldItalic]) {
    doc.registerFont(fontName, getFontBuffer(fontName));
  }
}

interface CustomizeOptions {
  fontFamily: FontSet;
  pageMargin: number;
  accentColor: string | null;
  photo?: { bytes: string; hash: string };
}

function buildCustomize(options: any): CustomizeOptions {
  const fontFamily = FONT_FAMILIES[options.fontFamily] || FONT_FAMILIES.helvetica;
  const pageMargin = Number(options.pageMargin) || PAGE_MARGIN;
  const accentColor = options.accentColor || null;
  return { fontFamily, pageMargin, accentColor, photo: options.photo };
}

function getLinkUrl(value: string, label: string = ''): string | null {
  const v = value.trim();
  const l = label.toLowerCase();
  
  if (v.includes('@') || l.includes('email') || l.includes('correo')) {
    const email = v.replace(/^mailto:/i, '');
    return `mailto:${email}`;
  }
  
  if (v.startsWith('http://') || v.startsWith('https://')) {
    return v;
  }
  
  if (
    v.includes('linkedin.com') || 
    v.includes('github.com') || 
    v.includes('vercel.app') ||
    v.includes('.com') ||
    v.includes('.net') ||
    v.includes('.org') ||
    v.includes('.app') ||
    v.includes('.dev') ||
    v.includes('.es')
  ) {
    return `https://${v}`;
  }
  
  return null;
}

function drawIcon(doc: any, type: string, x: number, y: number, size: number, color: string = '#000000'): boolean {
  const p = SVG_ICONS[type];
  if (!p) return false;
  doc.save().translate(x, y).scale(size / 24).path(p).fill(color).restore();
  return true;
}

export function parseCvMarkdown(content: string): CVContent {
  const cv = parseCvDocument(sanitizePdfText(content));
  if (!cv.name.trim()) cv.name = 'Curriculum Vitae';
  return cv;
}

function drawMarkdownText(
  doc: any,
  text: string,
  startX: number | null,
  startY: number | null,
  width: number,
  cust: CustomizeOptions,
  layout: any,
  options: any = {}
) {
  const ff = cust.fontFamily || FONT_FAMILIES.helvetica;
  const size = options.size || layout?.bodySize || 9;
  const color = options.color || COLORS.text;
  const align = options.align || 'left';
  const lineGap = options.lineGap ?? layout?.lineGap ?? 1.5;
  const continued = options.continued || false;

  const parts = text.split(/(\*\*.*?\*\*|\*.*?\*)/g);
  const activeParts = parts.filter(part => part !== '');

  if (activeParts.length === 0) {
    return;
  }

  activeParts.forEach((part, index) => {
    let currentFont = ff.regular;
    let cleanText = part;

    if (part.startsWith('**') && part.endsWith('**')) {
      currentFont = ff.bold;
      cleanText = part.substring(2, part.length - 2);
    } else if (part.startsWith('*') && part.endsWith('*')) {
      currentFont = ff.italic;
      cleanText = part.substring(1, part.length - 1);
    }

    doc.font(currentFont).fontSize(size).fillColor(color);

    const isLastPart = index === activeParts.length - 1;
    const partContinued = !isLastPart || continued;

    const textOpts: any = {
      width,
      align,
      lineGap,
      continued: partContinued
    };

    if (startX !== null && startY !== null && index === 0) {
      doc.text(cleanText, startX, startY, textOpts);
    } else {
      doc.text(cleanText, textOpts);
    }
  });
}

function slugifyFile(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();
}

// ==========================================
// TEMPLATE: HARVARD (DEFAULT CLASSIC)
// ==========================================

function drawSmallCapsText(doc: any, text: string, x: number, y: number, baseSize: number, fontBold: string, color: string) {
  doc.y = y;
  doc.font(fontBold).fontSize(baseSize).fillColor(color);
  doc.text(text.toUpperCase(), x, y, { lineBreak: false });
  doc.fontSize(baseSize);
  doc.y = y + baseSize + CV_METRICS.sectionTitleExtra;
}

function ensurePageRoom(doc: any, height: number) {
  const availablePageHeight = doc.page.maxY() - doc.page.margins.top;
  if (height > 0 && height <= availablePageHeight && doc.y + height > doc.page.maxY()) {
    doc.continueOnNewPage();
  }
}

function fontState(doc: any) {
  return { name: doc._font?.name as string | undefined, size: doc._fontSize as number | undefined };
}

function restoreFontState(doc: any, state: ReturnType<typeof fontState>) {
  if (state.name) doc.font(state.name);
  if (state.size) doc.fontSize(state.size);
}

function lineHeightFor(doc: any, font: string, size: number): number {
  const previous = fontState(doc);
  doc.font(font).fontSize(size);
  const height = doc.currentLineHeight(true);
  restoreFontState(doc, previous);
  return height;
}

function entryTitleRowHeight(doc: any, entry: Entry, layout: any, cust: CustomizeOptions): number {
  const previous = fontState(doc);
  const ff = cust.fontFamily || FONT_FAMILIES.helvetica;
  const cWidth = contentWidthPt(cust.pageMargin || PAGE_MARGIN);
  const columns = entryHeaderColumns(cWidth);
  doc.font(ff.bold).fontSize(layout.headingSize);
  const headingHeight = doc.heightOfString(entry.heading || ' ', {
    width: columns.headingWidth,
  });
  let dateHeight = 0;
  if (entry.date) {
    doc.font(ff.regular).fontSize(layout.metaSize);
    dateHeight = doc.heightOfString(entry.date, { width: columns.dateWidth });
  }
  restoreFontState(doc, previous);
  return Math.max(headingHeight, dateHeight);
}

function entryHeaderHeight(doc: any, entry: Entry, layout: any, cust: CustomizeOptions): number {
  const previous = fontState(doc);
  let height = entryTitleRowHeight(doc, entry, layout, cust);
  if (entry.subheading) {
    const ff = cust.fontFamily || FONT_FAMILIES.helvetica;
    const cWidth = contentWidthPt(cust.pageMargin || PAGE_MARGIN);
    doc.font(ff.italic).fontSize(layout.metaSize);
    height += CV_METRICS.entryDateNudge + doc.heightOfString(entry.subheading, { width: cWidth });
  }
  restoreFontState(doc, previous);
  return height;
}

function sectionLeadHeight(doc: any, section: Section, layout: any, cust: CustomizeOptions): number {
  const ff = cust.fontFamily || FONT_FAMILIES.helvetica;
  if (isSkillsSection(section.title)) {
    const first = section.paragraphs?.[0] ?? section.bullets?.[0];
    return first === undefined ? 0 : lineHeightFor(doc, ff.regular, layout.bodySize);
  }
  if (section.paragraphs?.length) return lineHeightFor(doc, ff.regular, layout.bodySize);
  if (section.entries?.length) return entryHeaderHeight(doc, section.entries[0], layout, cust);
  if (section.bullets?.length) return lineHeightFor(doc, ff.regular, layout.bodySize);
  return 0;
}

function drawSectionHeading(doc: any, title: string, layout: any, cust: CustomizeOptions, keepWithNext = 0) {
  const margin = cust.pageMargin || PAGE_MARGIN;
  const cWidth = contentWidthPt(margin);
  const ff = cust.fontFamily || FONT_FAMILIES.helvetica;
  const accent = cust.accentColor || COLORS.accent;
  const sectionGapHeight = doc.currentLineHeight(true) * layout.sectionGap;
  const headingHeight = layout.sectionSize + CV_METRICS.sectionTitleExtra
    + CV_METRICS.sectionRuleGap + CV_METRICS.afterSectionRule;
  ensurePageRoom(doc, sectionGapHeight + headingHeight + keepWithNext);

  doc.moveDown(layout.sectionGap);

  const startY = doc.y;
  drawSmallCapsText(doc, title, margin, startY, layout.sectionSize, ff.bold, accent);

  const ruleY = doc.y + CV_METRICS.sectionRuleGap;
  doc.moveTo(margin, ruleY)
    .lineTo(margin + cWidth, ruleY)
    .strokeColor(accent)
    .lineWidth(CV_METRICS.sectionRuleWidth)
    .stroke();

  doc.y = ruleY + CV_METRICS.afterSectionRule;
}

function drawParagraph(doc: any, text: string, layout: any, options: any = {}, cust: CustomizeOptions) {
  const ff = cust.fontFamily || FONT_FAMILIES.helvetica;
  const margin = cust.pageMargin || PAGE_MARGIN;
  const cWidth = contentWidthPt(margin);
  const size = options.size || layout.bodySize;
  const color = options.color || COLORS.text;
  const gap = options.gap ?? layout.paragraphGap;
  const align = options.align || 'left';

  drawMarkdownText(doc, text, margin, doc.y, cWidth, cust, layout, {
    size,
    color,
    align,
    lineGap: layout.lineGap
  });

  doc.moveDown(gap);
}

function drawBullet(doc: any, text: string, layout: any, cust: CustomizeOptions) {
  const ff = cust.fontFamily || FONT_FAMILIES.helvetica;
  const margin = cust.pageMargin || PAGE_MARGIN;
  const cWidth = contentWidthPt(margin);

  const bulletX = margin + CV_METRICS.bulletMark;
  const textX = margin + CV_METRICS.bulletText;
  doc.font(ff.regular)
    .fontSize(layout.bulletSize)
    .fillColor(COLORS.text);
  // Keep the mark with its first text line. Letting the mark paginate first
  // would leave it alone on one page and send the text to yet another page.
  if (doc.y + doc.currentLineHeight(true) > doc.page.maxY()) doc.continueOnNewPage();
  const startY = doc.y;
  doc.text('\u2022', bulletX, startY, { lineBreak: false });

  drawMarkdownText(doc, text, textX, startY, cWidth - CV_METRICS.bulletText, cust, layout, {
    size: layout.bodySize,
    color: COLORS.text,
    align: 'left',
    lineGap: layout.lineGap
  });

  doc.moveDown(layout.bulletGap);
}

function drawEntry(doc: any, entry: Entry, layout: any, cust: CustomizeOptions) {
  const ff = cust.fontFamily || FONT_FAMILIES.helvetica;
  const margin = cust.pageMargin || PAGE_MARGIN;
  const cWidth = contentWidthPt(margin);
  const columns = entryHeaderColumns(cWidth);
  const titleRowHeight = entryTitleRowHeight(doc, entry, layout, cust);

  ensurePageRoom(doc, entryHeaderHeight(doc, entry, layout, cust));
  const startY = doc.y;

  doc.font(ff.bold)
    .fontSize(layout.headingSize)
    .fillColor(COLORS.text);
  // PDFKit moves the heading when it does not fit. Reusing startY for the date
  // then draws the date past the bottom of the new page and opens a blank one.
  const headingStartsOnNextPage = startY > doc.page.maxY()
    || startY + titleRowHeight > doc.page.maxY();
  const headingY = headingStartsOnNextPage ? doc.page.margins.top : startY;

  doc.text(entry.heading, margin, headingY, {
    width: columns.headingWidth,
  });

  if (entry.date) {
    doc.font(ff.regular)
      .fontSize(layout.metaSize)
      .fillColor(COLORS.muted)
      .text(entry.date, margin + columns.dateX, headingY, {
        width: columns.dateWidth,
        align: 'right'
      });
  }

  doc.y = Math.max(doc.y, headingY + titleRowHeight);

  if (entry.subheading) {
    doc.y += CV_METRICS.entryDateNudge;
    doc.font(ff.italic)
      .fontSize(layout.metaSize)
      .fillColor(COLORS.text)
      .text(entry.subheading, margin, doc.y, {
        width: cWidth
      });
  }

  doc.moveDown(CV_METRICS.entryPreBullet);

  for (const paragraph of entry.paragraphs || []) {
    drawParagraph(doc, paragraph, layout, { gap: layout.paragraphGap }, cust);
  }

  for (const bullet of entry.bullets || []) {
    drawBullet(doc, bullet, layout, cust);
  }

  doc.moveDown(layout.entryGap);
}

function drawContactLines(doc: any, contact: ContactInfo[], layout: any, showIcons: boolean, cust: CustomizeOptions) {
  if (!contact.length) return;

  const ff = cust.fontFamily || FONT_FAMILIES.helvetica;
  const margin = cust.pageMargin || PAGE_MARGIN;
  const cWidth = contentWidthPt(margin);
  const sep = CV_METRICS.contactSeparator;
  const iconSize = layout.contactSize * CV_METRICS.contactIconScale;
  const iconGap = CV_METRICS.iconGap;

  doc.font(ff.regular)
    .fontSize(layout.contactSize)
    .fillColor(COLORS.muted);

  const lines: { items: any[], width: number }[] = [];
  let currentLine: any[] = [];
  let currentLineWidth = 0;

  contact.forEach((item, i) => {
    const labelPart = `${item.label}: `;
    const valuePart = item.value;
    const labelWidth = doc.widthOfString(labelPart);
    const valueWidth = doc.widthOfString(valuePart);
    const textWidth = labelWidth + valueWidth;
    const iconType = showIcons ? getIconType(item.label, item.value) : null;
    const iconWidth = iconType ? iconSize + iconGap : 0;
    const sepWidth = doc.widthOfString(sep);
    const itemWidth = iconWidth + textWidth;

    const widthToAdd = currentLine.length > 0 ? sepWidth + itemWidth : itemWidth;

    if (currentLine.length > 0 && currentLineWidth + widthToAdd > cWidth) {
      lines.push({ items: currentLine, width: currentLineWidth });
      currentLine = [{ labelPart, valuePart, labelWidth, valueWidth, iconType, iconWidth, sepWidth: 0, linkUrl: getLinkUrl(valuePart, item.label) }];
      currentLineWidth = itemWidth;
    } else {
      if (currentLine.length > 0) {
        currentLine[currentLine.length - 1].sepWidth = sepWidth;
      }
      currentLine.push({ labelPart, valuePart, labelWidth, valueWidth, iconType, iconWidth, sepWidth: 0, linkUrl: getLinkUrl(valuePart, item.label) });
      currentLineWidth += widthToAdd;
    }
  });

  if (currentLine.length > 0) {
    lines.push({ items: currentLine, width: currentLineWidth });
  }

  let currentY = doc.y;
  lines.forEach(line => {
    let currentX = margin + (cWidth - line.width) / 2;
    line.items.forEach((data) => {
      if (data.iconType) {
        drawIcon(doc, data.iconType, currentX, currentY - CV_METRICS.iconLift, iconSize, COLORS.muted);
        currentX += data.iconWidth;
      }
      
      doc.text(data.labelPart, currentX, currentY, { lineBreak: false });
      currentX += data.labelWidth;
      
      const textOpts: any = { lineBreak: false };
      doc.text(data.valuePart, currentX, currentY, textOpts);
      
      if (data.linkUrl) {
        doc.link(currentX, currentY, data.valueWidth, layout.contactSize, data.linkUrl);
      }
      currentX += data.valueWidth;
      
      if (data.sepWidth > 0) {
        doc.text(sep, currentX, currentY, { lineBreak: false });
        currentX += data.sepWidth;
      }
    });
    currentY += layout.contactSize + CV_METRICS.contactLineExtra;
  });

  doc.y = currentY - CV_METRICS.contactLineExtra;
}

function drawSkillsSection(doc: any, section: Section, layout: any, cust: CustomizeOptions) {
  const ff = cust.fontFamily || FONT_FAMILIES.helvetica;
  const margin = cust.pageMargin || PAGE_MARGIN;
  const cWidth = contentWidthPt(margin);
  const accent = cust.accentColor || COLORS.accent;

  const items = [...(section.paragraphs || []), ...(section.bullets || [])];
  const firstLineHeight = items.length ? lineHeightFor(doc, ff.regular, layout.bodySize) : 0;
  drawSectionHeading(doc, section.title, layout, cust, firstLineHeight);
  if (!items.length) return;

  for (const item of items) {
    const colonIdx = item.indexOf(':');
    if (colonIdx !== -1) {
      const label = item.substring(0, colonIdx).trim();
      const value = item.substring(colonIdx + 1).trim();
      const cleanLabel = cleanMarkdownInline(label);
      const startY = doc.y;

      doc.font(ff.bold)
        .fontSize(layout.bodySize)
        .fillColor(accent)
        .text(cleanLabel + ': ', margin + CV_METRICS.skillIndent, startY, {
          continued: true,
          width: cWidth - CV_METRICS.skillIndent
        });

      drawMarkdownText(doc, value, null, null, cWidth - CV_METRICS.skillIndent, cust, layout, {
        size: layout.bodySize,
        color: COLORS.text,
        lineGap: layout.lineGap
      });

      doc.moveDown(CV_METRICS.skillMoveDown);
    } else {
      drawMarkdownText(doc, item, margin + CV_METRICS.skillIndent, doc.y, cWidth - CV_METRICS.skillIndent, cust, layout, {
        size: layout.bodySize,
        color: COLORS.text,
        lineGap: layout.lineGap
      });
      doc.moveDown(CV_METRICS.skillMoveDown);
    }
  }
}

function renderCvPdf(doc: any, cv: CVContent, layout: any, showIcons: boolean, cust: CustomizeOptions) {
  const ff = cust.fontFamily || FONT_FAMILIES.helvetica;
  const margin = cust.pageMargin || PAGE_MARGIN;
  const cWidth = contentWidthPt(margin);
  const accent = cust.accentColor || COLORS.accent;

  doc.info.Title = `CV - ${cv.name}`;
  doc.info.Author = cv.name;
  doc.info.Subject = 'Curriculum Vitae';

  const photo = cust.photo;
  const nameX = margin + (photo ? CV_PHOTO.width + CV_PHOTO.gap : 0);
  const nameWidth = cWidth - (nameX - margin);
  if (photo) {
    doc.save().rect(margin, margin, CV_PHOTO.width, CV_PHOTO.height).clip();
    doc.image(Buffer.from(photo.bytes, 'base64'), margin, margin, { cover: [CV_PHOTO.width, CV_PHOTO.height], align: 'center', valign: 'center' });
    doc.restore();
  }

  doc.font(ff.bold)
    .fontSize(layout.nameSize)
    .fillColor(photo ? accent : COLORS.text)
    .text(cv.name.toUpperCase(), nameX, margin || PAGE_MARGIN, {
      width: nameWidth,
      align: photo ? 'left' : 'center',
      characterSpacing: CV_METRICS.nameCharacterSpacing
    });

  doc.moveDown(CV_METRICS.nameMoveDown);
  if (photo) {
    const iconSize = layout.contactSize * CV_METRICS.contactIconScale;
    doc.font(ff.regular).fontSize(layout.contactSize).fillColor(COLORS.muted);
    const items = cv.contact.map(item => ({
      textWidth: doc.widthOfString(`${item.label}: ${item.value}`),
      iconWidth: showIcons && getIconType(item.label, item.value) ? iconSize + CV_METRICS.iconGap : 0,
    }));
    const rows = wrapPhotoContactItems(items, nameWidth);
    const columnWidth = (nameWidth - CV_PHOTO.gap) / 2;
    for (const row of rows) {
      const rowY = doc.y;
      let rowBottom = rowY;
      row.forEach((index, column) => {
        const item = cv.contact[index];
        const icon = showIcons ? getIconType(item.label, item.value) : null;
        const indent = items[index].iconWidth;
        const x = nameX + column * (columnWidth + CV_PHOTO.gap);
        const width = row.length === 2 ? columnWidth : nameWidth;
        if (icon) drawIcon(doc, icon, x, rowY - CV_METRICS.iconLift, iconSize, COLORS.muted);
        doc.text(`${item.label}: ${item.value}`, x + indent, rowY, { width: width - indent, lineGap: CV_METRICS.contactLineExtra, link: getLinkUrl(item.value, item.label) ?? undefined });
        rowBottom = Math.max(rowBottom, doc.y);
      });
      doc.y = rowBottom;
    }
    doc.y = Math.max(margin + CV_PHOTO.height, doc.y);
  } else drawContactLines(doc, cv.contact, layout, showIcons, cust);

  const headerRuleY = doc.y + CV_METRICS.headerRuleGap;
  doc.moveTo(margin, headerRuleY)
    .lineTo(margin + cWidth, headerRuleY)
    .strokeColor(accent)
    .lineWidth(CV_METRICS.headerRuleWidth)
    .stroke();

  doc.y = headerRuleY + CV_METRICS.afterHeaderRule;

  for (const section of cv.sections) {
    if (isSkillsSection(section.title)) {
      drawSkillsSection(doc, section, layout, cust);
    } else {
      drawSectionHeading(doc, section.title, layout, cust, sectionLeadHeight(doc, section, layout, cust));

      for (const paragraph of section.paragraphs || []) {
        drawParagraph(doc, paragraph, layout, {}, cust);
      }

      for (const entry of section.entries || []) {
        drawEntry(doc, entry, layout, cust);
      }

      for (const bullet of section.bullets || []) {
        drawBullet(doc, bullet, layout, cust);
      }
    }
    doc.moveDown(layout.sectionGap);
  }
}

// ==========================================
// TEMPLATE: MODERN (PETROLEUM BLUE SIDEBAR)
// ==========================================

// ==========================================
// INTEGRATED GENERATOR
// ==========================================

export type PdfBufferResult = {
  buffer: Buffer;
  /** Y of each new page in the continuous flow, in points from the top of page 1. */
  pageBreaks: number[];
};

function trackPageBreaks(doc: PDFKit.PDFDocument): number[] {
  const breaks: number[] = [];
  let origin = 0;
  let pageIndex = 0;
  const target = doc as PDFKit.PDFDocument & {
    continueOnNewPage: (options?: PDFKit.PDFDocumentOptions) => PDFKit.PDFDocument;
  };
  const original = target.continueOnNewPage.bind(target);
  target.continueOnNewPage = (options) => {
    // The continuous editor flow contains the top margin only once. PDFKit
    // reapplies it on every page, so remove it from later pages' local y values.
    const localY = doc.y - (pageIndex > 0 ? doc.page.margins.top : 0);
    const at = origin + localY;
    if (at > origin) breaks.push(at);
    origin += localY;
    pageIndex += 1;
    return original(options);
  };
  return breaks;
}

/** Render the candidate's reviewed text as written. PDFKit flows long paragraphs across A4 pages.
 * The cover letter never inherits a CV's header, photo, links or private preparation notes. */
function renderLetter(content: string): Promise<PdfBufferResult> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 64 });
    const chunks: Buffer[] = [];
    doc.on('data', chunk => chunks.push(chunk));
    doc.on('error', reject);
    doc.on('end', () => resolve({ buffer: Buffer.concat(chunks), pageBreaks: [] }));
    doc.font(getFontBuffer(FONT_FAMILIES.times.regular)).fontSize(12).fillColor('#151515');
    const text = content.trim().normalize('NFC').replace(/\r\n?/g, '\n')
      .replace(/\t/g, '    ').replace(/\n(?:[ ]*\n){2,}/g, '\n\n');
    doc.text(text, { align: 'left', lineGap: 3, width: doc.page.width - 128 });
    doc.end();
  });
}

export function generatePdfBuffer(markdown: string, options: any = {}): Promise<PdfBufferResult> {
  if (options.documentKind === 'cover-letter') return renderLetter(markdown);
  return new Promise((resolve, reject) => {
    try {
      const cv = parseCvMarkdown(markdown);
      const fontScale = getFontScale(options.fontSize || 12.5);
      const layout = scaleLayout(fontScale);
      const customize = buildCustomize(options);
      const margin = customize.pageMargin;

      const doc = new PDFDocument({
        size: 'A4',
        margins: {
          top: margin,
          bottom: margin,
          left: 0,
          right: 0
        },
        bufferPages: true
      });

      // Register the TrueType fonts of the selected family from in-memory buffers
      // (read from disk once per process, not once per render).
      registerFontFamily(doc, customize.fontFamily);

      const pageBreaks = trackPageBreaks(doc);
      const chunks: Buffer[] = [];
      doc.on('data', (chunk) => chunks.push(chunk));
      doc.on('end', () => resolve({ buffer: Buffer.concat(chunks), pageBreaks }));
      doc.on('error', (err) => reject(err));

      renderCvPdf(doc, cv, layout, options.showIcons !== false, customize);

      doc.end();
    } catch (error) {
      reject(error);
    }
  });
}
