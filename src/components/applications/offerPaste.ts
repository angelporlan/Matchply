import type { ClipboardEvent } from 'react';
import { normalizePastedOfferUrl, usableOfferDescription, type ImportedOffer } from '@/lib/offer-import/types';

export type NewOfferSource = { mode: 'link' | 'text'; value: string } | { mode: 'review'; offer: ImportedOffer };

// Inspect the paste before the role field truncates it or the board stores it as a filter.
// The user still chooses whether to read, save or analyse the posting in the dialog.
export function handleOfferPaste(event: ClipboardEvent<HTMLInputElement>, open: (source: NewOfferSource) => void) {
  const text = event.clipboardData.getData('text/plain').trim();
  if (/^(?:https?:\/\/|www\.)\S+$/i.test(text)) {
    event.preventDefault();
    const url = /^www\./i.test(text) ? 'https://' + text : text;
    let value = url;
    try { value = normalizePastedOfferUrl(url); } catch { /* Let the candidate correct the URL. */ }
    open({ mode: 'link', value });
  } else if (text.length > 120 && /[\r\n]/.test(text) && usableOfferDescription(text)) {
    event.preventDefault();
    open({ mode: 'text', value: text });
  }
}
