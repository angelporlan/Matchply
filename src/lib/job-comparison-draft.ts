import { manualOffer } from '@/lib/offer-import/manual';
import { MAX_JOB_TEXT, validJobText } from '@/lib/job-comparison';

const SELECTION = 'matchply:comparison:selection';
const NEXT = 'matchply:comparison:next';
const MINUTE = 60_000;

type Tab = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
type Selection = { selected: string; other?: string };

function write(key: string, fields: Record<string, string | undefined>, storage?: Tab) {
  try {
    (storage ?? window.sessionStorage).setItem(key, JSON.stringify({ ...fields, created: Date.now() }));
    return true;
  } catch { return false; }
}

function read(key: string, maxMinutes: number, storage?: Tab) {
  try {
    const tab = storage ?? window.sessionStorage;
    const raw = tab.getItem(key);
    if (!raw) return null;
    if (key === SELECTION) tab.removeItem(key);
    if (raw.length <= 12 * MAX_JOB_TEXT + 512) {
      const data = JSON.parse(raw);
      if (Number.isSafeInteger(data?.created)) {
        const age = Date.now() - data.created;
        if (age >= 0 && age <= maxMinutes * MINUTE) return data;
      }
    }
  } catch { /* Invalid or blocked storage cannot restore an offer. */ }
  if (key === NEXT) forgetNextJob(storage);
  return null;
}

/** Only after a click. Never put job text, skills or visitor identifiers in the link. */
export function passComparison({ selected, other }: Selection, storage?: Tab) {
  if (!validJobText(selected) || (other !== undefined && !validJobText(other))) return false;
  return write(SELECTION, { selected, other }, storage);
}

export function takeComparison(storage?: Tab) {
  const data = read(SELECTION, 5, storage);
  if (!validJobText(data?.selected)) return null;
  const offer = manualOffer(data.selected);
  return offer ? { offer, other: validJobText(data.other) ? data.other as string : null } : null;
}

/** Separate from optimization parameters so only the chosen job can reach the server. */
export function keepNextJob(baseCvId: string, requestId: string, description: string, storage?: Tab) {
  return Boolean(baseCvId && requestId) && validJobText(description) && write(NEXT, { baseCvId, requestId, description }, storage);
}

/** The original, the request and its resulting document must all belong to this flow. */
export function bindNextJob(baseCvId: string, requestId: string, cvId: string, storage?: Tab) {
  const data = read(NEXT, 30, storage);
  if (!baseCvId || !requestId || !cvId || data?.baseCvId !== baseCvId || data.requestId !== requestId
    || !validJobText(data.description)) return;
  try {
    (storage ?? window.sessionStorage).setItem(NEXT, JSON.stringify({
      baseCvId, cvId, created: data.created, description: data.description,
    }));
  } catch { forgetNextJob(storage); }
}

/** Signing up after the first PDF reopens the same editor in this tab. */
export function readNextJob(baseCvId: string, cvId: string, storage?: Tab) {
  const data = read(NEXT, 30, storage);
  return baseCvId && cvId && data?.baseCvId === baseCvId && data.cvId === cvId && validJobText(data.description)
    ? manualOffer(data.description) : null;
}

export function forgetNextJob(storage?: Tab) {
  try { (storage ?? window.sessionStorage).removeItem(NEXT); } catch { /* Storage unavailable. */ }
}
