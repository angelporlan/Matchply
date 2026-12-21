import { load } from 'cheerio';
import { isOfferAccessWall } from '@/lib/offer-import/extract';
import { downloadPublicPage } from '@/lib/offer-import/public-page';
import { linkedInJobId, normalizePastedOfferUrl, sameOfferUrl } from '@/lib/offer-import/types';
import { MAX_LABEL, MAX_QUESTIONS, manualOnly, sanitizeQuestions, type FormQuestion } from './questions';

const SKIP = /^(?:select(?: an option)?|please select|selecciona(?: una opción)?|elige una opción|[-–—]+|choose(?: one)?)$/i;
const FORM = /apply|application|candidate|vacancy|career|recruit|postul|candidatur|solicitud|job[-_ ]?form/i;
const UNRELATED = /newsletter|subscribe|account|search|sign[-_ ]?(?:in|up)|login|password|alert|feedback|suscri|contact[-_ ]?us|busca[rd]/i;
const tidy = (text: string) => text.replace(/\s+/g, ' ').trim();

/** Read labels from one application form only. Never copy a page's values, hidden fields or page scripts. */
export function extractPublicQuestions(html: string): { questions: FormQuestion[]; truncated: boolean } {
  if (isOfferAccessWall(html)) throw new Error('OFFER_PORTAL_BLOCKED');
  const $ = load(html);
  $('script,style,noscript,template,nav,footer,aside,[hidden],[inert],[aria-hidden=true],[disabled]').remove();
  $('[style]').each((_, node) => {
    if (/(?:display\s*:\s*none|visibility\s*:\s*hidden)/i.test($(node).attr('style') || '')) $(node).remove();
  });
  const labels = new Map<string, string>();
  $('label[for]').each((_, node) => {
    const id = $(node).attr('for');
    if (id) labels.set(id, tidy($(node).clone().find('input,textarea,select').remove().end().text()));
  });
  const idText = new Map<string, string>();
  $('[aria-labelledby]').each((_, node) => {
    for (const id of ($(node).attr('aria-labelledby') || '').split(/\s+/)) if (id) idText.set(id, '');
  });
  $('[id]').each((_, node) => {
    const id = $(node).attr('id')!;
    if (idText.has(id)) idText.set(id, tidy($(node).text()));
  });
  const results: Array<{ priority: number; questions: FormQuestion[] }> = [];
  $('form,[role=form]').slice(0, 25).each((_, form) => {
    const root = $(form);
    const tag = ['id','name','class','action','aria-label'].map(key => root.attr(key) || '').join(' ');
    if (UNRELATED.test(tag) || root.find('input[type=password]').length) return;
    const identified = FORM.test(tag) || FORM.test(root.find('h1,h2,h3,button[type=submit]').first().text());
    if (!identified && !root.find('input[type=file]').length) return;
    const questions: FormQuestion[] = [];
    const radioGroups = new Map<string, FormQuestion>();
    root.find('input,textarea,select').slice(0, 200).each((_, node) => {
      const field = $(node);
      const type = (field.attr('type') || 'text').toLowerCase();
      if (!['text','number','email','tel','url','radio','date'].includes(type) || field.is('[readonly]') || field.attr('tabindex') === '-1') return;
      const labelledBy = (field.attr('aria-labelledby') || '').split(/\s+/).map(id => idText.get(id)).filter(Boolean).join(' ');
      const label = tidy(labels.get(field.attr('id') || '') || field.attr('aria-label') || labelledBy ||
        field.closest('label').clone().find('input,textarea,select').remove().end().text() || field.attr('placeholder') || '');
      if (type === 'radio') {
        const name = field.attr('name');
        const legend = tidy(field.closest('fieldset').find('legend').first().text());
        if (!name || !legend || !label || manualOnly(legend) || legend.length > MAX_LABEL || label.length > 120) return;
        const group = radioGroups.get(name) ?? { question: legend, options: [] };
        if (!radioGroups.has(name)) { radioGroups.set(name, group); questions.push(group); }
        group.options!.push(label);
        return;
      }
      if (!label || label.length > MAX_LABEL || manualOnly(label) || /^(?:search|buscar|captcha|captcha code)$/i.test(label)) return;
      const options = field.find('option:not([disabled])').toArray().filter(o => $(o).attr('value') !== '')
        .map(o => tidy($(o).text())).filter(option => option && !SKIP.test(option));
      questions.push({ question: label, ...(options.length && options.length <= 40 && options.every(o => o.length <= 120) && { options }) });
    });
    const parsed: FormQuestion[] = [];
    for (const field of questions) {
      try { parsed.push(...sanitizeQuestions([field])); } catch { /* Skip unusable labels individually. */ }
    }
    if (parsed.length) results.push({ priority: (identified ? 500 : 0) + parsed.length, questions: parsed });
  });
  const form = results.sort((a, b) => b.priority - a.priority)[0];
  if (!form) return { questions: [], truncated: false };
  return { questions: sanitizeQuestions(form.questions.slice(0, MAX_QUESTIONS)), truncated: form.questions.length > MAX_QUESTIONS };
}

// An ATS often serves the job at /company/123 and the actual form at /company/123/apply.
// Follow only that explicit link. Never browse other vacancies, form actions, or unrelated hosts.
function postingIdentity(raw: string) {
  const url = new URL(raw);
  if (url.username || url.password) return null;
  for (const key of Array.from(url.searchParams.keys())) {
    if (/^(utm_.+|trk|trackingId|refId|ref|source|fbclid|gclid)$/i.test(key)) url.searchParams.delete(key);
  }
  url.searchParams.sort();
  const path = url.pathname.replace(/\/$/, '').replace(/\/apply$/, '');
  if ((!path || /^\/(?:jobs|careers|vacancies)$/.test(path)) && !url.search) return null;
  return url.origin + path + url.search;
}

function applicationLink(html: string, url: string) {
  if (linkedInJobId(url) || /\/apply\/?$/.test(new URL(url).pathname)) return;
  const $ = load(html);
  const identity = postingIdentity(url);
  if (!identity) return;
  for (const element of $('a[href]').slice(0, 250).toArray()) {
    const anchor = $(element);
    if (anchor.closest('nav,footer,aside,[hidden],[inert],[aria-hidden=true]').length ||
        !/\b(apply|postular(?:me|se)?|solicitar|inscribir(?:me|se)?|candidatura)\b/i.test(anchor.text() + ' ' + (anchor.attr('aria-label') || ''))) continue;
    try {
      const link = new URL(anchor.attr('href')!, url);
      if (link.protocol === 'https:' && /\/apply\/?$/.test(link.pathname) && postingIdentity(link.href) === identity) {
        return normalizePastedOfferUrl(link.href);
      }
    } catch { /* Invalid links do not make a public posting unusable. */ }
  }
}

export async function readPublicQuestions(raw: string, download = downloadPublicPage) {
  try {
    const url = normalizePastedOfferUrl(raw);
    const signal = AbortSignal.timeout(6000);
    const page = await download(url, signal);
    const identity = postingIdentity(url);
    if (linkedInJobId(url) ? !sameOfferUrl(url, page.url) : !identity || identity !== postingIdentity(page.url)) throw new Error();
    let result = extractPublicQuestions(page.html);
    if (!result.questions.length) {
      const next = applicationLink(page.html, page.url);
      if (!next) throw new Error();
      const form = await download(next, signal);
      if (postingIdentity(form.url) !== identity) throw new Error();
      result = extractPublicQuestions(form.html);
    }
    if (!result.questions.length) throw new Error();
    return result;
  } catch { throw new Error('FORM_NOT_PUBLIC'); }
}
