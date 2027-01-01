import { contactFieldKey } from '@/lib/cv-contact-fields';
import { parseCvDocument, type CVContent, type Entry } from '@/lib/cv-document';
import type { CvAnalysis } from './types';

const normalize = (value: string) => value.normalize('NFKC').replace(/[*_`]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

type Term = [label: string, pattern: RegExp];
const technologies: Term[] = [
  ['Python', /\bpython\b/i],
  ['FastAPI', /\bfastapi\b/i],
  ['LangChain', /\blangchain\b/i],
  ['Kubernetes', /\bkubernetes\b|\bk8s\b/i],
  ['Docker', /\bdocker\b/i],
  ['React', /\breact(?:\.?js)?\b/i],
  ['Next.js', /\bnext\.?js\b/i],
  ['Node.js', /\bnode\.?js\b/i],
  ['TypeScript', /\btypescript\b|\btsx?\b/i],
  ['JavaScript', /\bjavascript\b|\bjs\b|\bes6\b/i],
  ['PostgreSQL', /\bpostgres(?:ql)?\b/i],
  ['MySQL', /\bmysql\b/i],
  ['MongoDB', /\bmongodb\b/i],
  ['AWS', /\baws\b|amazon web services/i],
  ['Azure', /\bazure\b/i],
  ['GCP', /\bgcp\b|google cloud/i],
  ['PyTorch', /\bpytorch\b/i],
  ['TensorFlow', /\btensorflow\b/i],
  ['Django', /\bdjango\b/i],
  ['Flask', /\bflask\b/i],
  ['Vue.js', /\bvue(?:\.?js)?\b/i],
  ['Angular', /\bangular\b/i],
  ['Java', /\bjava\b(?![ -]+script\b)/i],
  ['Go', /\b(?:Golang|golang|GOLANG|(?:Go|GO)(?![ -](?:to|To|TO|live|Live|LIVE|further|ahead|beyond|forward)\b))\b/],
  ['Rust', /\brust\b/i],
  ['Swift', /\bswift\b/i],
  ['Kotlin', /\bkotlin\b/i],
  ['Flutter', /\bflutter\b/i],
  ['Terraform', /\bterraform\b/i],
  ['Redis', /\bredis\b/i],
  ['GraphQL', /\bgraphql\b/i],
  ['Spark', /\bspark\b/i],
  ['Airflow', /\bairflow\b/i],
];

const jobTerms: Term[] = [
  ...technologies,
  ['C++', /\bC\+\+(?!\+)/i],
  ['C#', /\bC#(?!#)/i],
  ['.NET', /(?<![\w-])(?:asp)?\.NET\b|\bdotnet\b/i],
  ['COBOL', /\bcobol\b/i],
  ['PHP', /\bPHP\b/i],
  ['Laravel', /\bLaravel\b/i],
  ['SQL', /\bSQL\b/i],
  ['Power BI', /\bPower\s?BI\b/i],
  ['Tableau', /\bTableau\b/i],
  ['Excel', /\bExcel\b/i],
  ['Salesforce', /\bSalesforce\b/i],
  ['HubSpot', /\bHubSpot\b/i],
  ['SAP', /\bSAP\b/i],
  ['Zendesk', /\bZendesk\b/i],
  ['Google Analytics', /\bGoogle Analytics\b|\bGA4\b/i],
  ['SEO', /\bSEO\b/i],
  ['Figma', /\bFigma\b/i],
  ['AutoCAD', /\bAutoCAD\b/i],
  ['SolidWorks', /\bSolidWorks\b/i],
  ['Jira', /\bJira\b/i],
  ['Scrum', /\bScrum\b/i],
  ['Kanban', /\bKanban\b/i],
  ['ITIL', /\bITIL\b/i],
  ['PRINCE2', /\bPRINCE2\b/i],
  ['PMP', /\bPMP\b/i],
  ['ISO 9001', /\bISO\s?9001\b/i],
  ['Spring Boot', /\bSpring[ -]?Boot\b/i],
  ['Scala', /\bScala\b/i],
  ['Snowflake', /\bSnowflake\b/i],
  ['Databricks', /\bDatabricks\b/i],
  ['Jenkins', /\bJenkins\b/i],
  ['Playwright', /\bPlaywright\b/i],
  ['Power Automate', /\bPower Automate\b/i],
  ['Dynamics 365', /\bDynamics 365\b|\bD365\b/i],
  ['Microsoft 365', /\b(?:Microsoft |Office |M)365\b/i],
  ['Microsoft Office', /\b(?:Microsoft|MS)\s+Office\b(?!\s*365\b)/i],
  ['Windows', /\b(?:Windows|WINDOWS|windows(?= (?:server|os|\d{1,2})\b))\b/],
  ['Linux', /\bLinux\b/i],
  ['Looker Studio', /\bLooker Studio\b|\bGoogle Data Studio\b/i],
  ['Google Ads', /\bGoogle Ads\b|\bAdWords\b/i],
  ['Meta Ads', /\bMeta Ads\b|\bFacebook Ads\b/i],
  ['Mailchimp', /\bMailchimp\b/i],
  ['WordPress', /\bWordPress\b/i],
  ['Shopify', /\bShopify\b/i],
  ['Illustrator', /\b(?:Adobe )?Illustrator\b/i],
  ['Photoshop', /\b(?:Adobe )?Photoshop\b/i],
  ['InDesign', /\b(?:Adobe )?InDesign\b/i],
  ['Revit', /\bRevit\b/i],
  ['BIM', /\bBIM\b/i],
  ['Six Sigma', /\bSix Sigma\b/i],
  ['ISO 27001', /\bISO(?:\/IEC)?\s?27001\b/i],
  ['IFRS', /\bIFRS\b|\bNIIF\b/i],
  ['US GAAP', /\bUS GAAP\b/i],
  ['A3', /\ba3(?:asesor|nom|eco|con|ERP)\b/i],
  ['Sage', /\bSage (?:50|200|X3|Intacct)\b/i],
  ['Odoo', /\bOdoo\b/i],
  ['MATLAB', /\bMATLAB\b/i],
  ['SPSS', /\bSPSS\b/i],
];

/** Stable labels group public aliases such as K8s and Kubernetes. Never store free-form text. */
export function jobTermLabels(text: string) {
  return jobTerms.flatMap(([label, pattern]) => pattern.test(text) ? [label] : []);
}

/** Only public job words can leave this comparison. A mention is not a claim of proficiency. */
export function compareJobTerms(description: string, base: string) {
  const shared: string[] = [], other: string[] = [];
  for (const [, pattern] of jobTerms) {
    const mention = description.match(pattern)?.[0];
    if (mention) (pattern.test(base) ? shared : other).push(mention);
  }
  return { hasBase: !!base.trim(), shared, other };
}

/** Return the word that appears in the draft, never an internal regex or a private source excerpt. */
export function newTechnologies(content: string, original: string) {
  return technologies.flatMap(([, pattern]) => {
    const found = content.match(pattern);
    return found && !pattern.test(original) ? [found[0]] : [];
  });
}

function contactKeys(cv: CVContent) {
  const values = new Set<string>();
  for (const contact of cv.contact) {
    const kind = contactFieldKey(contact);
    if (!kind || kind === 'location') continue;
    const value = kind === 'phone' ? contact.value.replace(/\D/g, '') :
      contact.value.toLowerCase().replace(/^(https?:\/\/)?(www\.)?/, '').replace(/\/$/, '').trim();
    if (value) values.add(kind + ':' + value);
  }
  return values;
}

export function changedContact(source: CVContent, draft: CVContent, rawSource = '') {
  const before = contactKeys(source);
  const after = contactKeys(draft);
  // Imported CVs sometimes have a free-text preamble instead of labelled contact fields.
  const preamble = rawSource.split(/^##\s/m, 1)[0].toLowerCase();
  const alreadyPresent = (key: string) => {
    const value = key.slice(key.indexOf(':') + 1);
    if (key.startsWith('phone:')) return value.length >= 7 && preamble.replace(/\D/g, '').includes(value);
    return preamble.split(/[\s|<>()[\],;]+/).some(token => token.replace(/^(https?:\/\/)?(www\.)?/, '').replace(/\/$/, '') === value);
  };
  // A disappearing field is worth a manual check, too.
  return { added: Array.from(after).some(key => !before.has(key) && !alreadyPresent(key)), removed: Array.from(before).some(key => !after.has(key)) };
}

function figures(text: string) {
  // Keep the unit with its value. A year or a count is not evidence of a budget
  // or a percentage. Do not equate decimal and thousands separators blindly.
  return (text.match(/(?:[€$][ \t\u00a0]*|\b)\d+(?:[.,]\d+)*(?:[ \t\u00a0]*(?:%|€|\$|x\b|EUR\b|USD\b))?/gi) ?? [])
    .map(raw => raw.replace(/\s+/g, '').replace(/eur$/i, '€').replace(/usd$/i, '$')
      .replace(/^([€$])(.+)$/, '$2$1').replace(/X$/, 'x').replace(/^(\d+),(\d{1,2})(?=\D?$)/, '$1.$2'));
}

export function newFigures(content: string, original: string) {
  const allowed = new Set(figures(original));
  return Array.from(new Set(figures(content))).filter(value => !allowed.has(value));
}

function metrics(text: string) {
  const years = (text.match(/\b\d+(?:[.,]\d+)?\s*(?:años?|years?)\b/gi) ?? [])
    .map(value => value.replace(/\s+/g, '').replace(',', '.').replace(/(?:years?|años?)$/i, 'y'));
  return [...figures(text).filter(value => /[%€$x]$/.test(value)), ...years];
}
const entryText = (entry: Entry) => [...entry.bullets, ...entry.paragraphs].join('\n');
const signature = (entry: Entry) => JSON.stringify([normalize(entry.heading), normalize(entry.subheading), normalize(entry.date)]);

/** A figure that belongs to a different role is not proof for this one, even if it is in the CV. */
export function movedMetrics(source: CVContent, draft: CVContent, profile = '') {
  const all = new Set<string>();
  const records = new Map<string, Set<string>>();
  for (const section of source.sections) for (const entry of section.entries) {
    const key = signature(entry);
    const values = records.get(key) ?? new Set<string>();
    for (const value of metrics(entryText(entry))) { values.add(value); all.add(value); }
    records.set(key, values);
  }
  const supplied = new Set(metrics(profile));
  const moved: string[] = [];
  for (const section of draft.sections) for (const entry of section.entries) {
    const previous = records.get(signature(entry));
    if (!previous) continue;
    for (const value of metrics(entryText(entry))) {
      if (all.has(value) && !previous.has(value) && !supplied.has(value)) moved.push(value + ' · ' + entry.heading);
    }
  }
  return Array.from(new Set(moved));
}

export type FactDifference = { kind: 'identity' | 'contact' | 'entry' | 'omission' | 'metric' | 'moved' | 'level' | 'skill'; value: string };

/** Interactive comparison against the visible source only. Edits are allowed even when the profile adds other facts. */
export function reviewCvFacts(content: string, original: string, analysis: CvAnalysis | null = null) {
  if (!original || original === content) return [];
  const source = parseCvDocument(original), draft = parseCvDocument(content);
  const changes = new Map<string, FactDifference>();
  const add = (kind: FactDifference['kind'], value = '') => changes.set(kind + '/' + value, { kind, value: value.slice(0, 160) });
  if (normalize(source.name) !== normalize(draft.name)) add('identity');
  const contact = changedContact(source, draft, original);
  if (contact.added || contact.removed) add('contact');
  const entries = (doc: CVContent) => new Map(doc.sections.flatMap(section => section.entries)
    .map(entry => [signature(entry), [entry.heading, entry.subheading, entry.date].filter(Boolean).join(' · ')]));
  const before = entries(source), after = entries(draft);
  before.forEach((name, key) => { if (!after.has(key)) add('omission', name); });
  after.forEach((name, key) => { if (!before.has(key)) add('entry', name); });
  for (const value of movedMetrics(source, draft)) add('moved', value);
  for (const value of newFigures(content, original)) add('metric', value);
  for (const value of content.match(/\b[ABC][12]\b/g) ?? []) if (!original.includes(value)) add('level', value);
  for (const keyword of newTechnologies(content, original)) add('skill', keyword);
  const oldText = normalize(original), newText = normalize(content);
  for (const keyword of analysis?.keywords ?? []) {
    const term = normalize(keyword.termino);
    if (keyword.evidencia === 'ninguna' && term.length > 2 && !oldText.includes(term) && newText.includes(term)) add('skill', keyword.termino);
  }
  return Array.from(changes.values());
}
