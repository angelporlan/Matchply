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

function take(key: string, maxMinutes: number, storage?: Tab) {
  try {
    const tab = storage ?? window.sessionStorage;
    const raw = tab.getItem(key);
    if (!raw) return null;
    tab.removeItem(key);
    if (raw.length > 12 * MAX_JOB_TEXT + 512) return null;
    const data = JSON.parse(raw);
    if (!Number.isSafeInteger(data?.created)) return null;
    const age = Date.now() - data.created;
    if (age < 0 || age > maxMinutes * MINUTE) return null;
    return data;
  } catch { return null; }
}

/** Only after a click. Never put job text, skills or visitor identifiers in the link. */
export function passComparison({ selected, other }: Selection, storage?: Tab) {
  if (!validJobText(selected) || (other !== undefined && !validJobText(other))) return false;
  return write(SELECTION, { selected, other }, storage);
}

export function takeComparison(storage?: Tab) {
  const data = take(SELECTION, 5, storage);
  if (!validJobText(data?.selected)) return null;
  const offer = manualOffer(data.selected);
  return offer ? { offer, other: validJobText(data.other) ? data.other as string : null } : null;
}

/** Separate from optimization parameters so only the chosen job can reach the server. */
export function keepNextJob(baseCvId: string, description: string, storage?: Tab) {
  return Boolean(baseCvId) && validJobText(description) && write(NEXT, { baseCvId, description }, storage);
}

export function takeNextJob(baseCvId: string, storage?: Tab) {
  const data = take(NEXT, 30, storage);
  return baseCvId && data?.baseCvId === baseCvId && validJobText(data.description)
    ? manualOffer(data.description) : null;
}
