'use client';

import { useEffect, useRef } from 'react';
import { resolveOfferIdentity } from '@/lib/offer-fields';
import { usableOfferDescription, type ImportedOffer } from '@/lib/offer-import/types';

// The extension can only propose an editable draft. This event never initiates a request,
// saves data, returns account information or authorizes a match.
export function useLinkedInDraft(enabled: boolean, receive: (url: string, offer: ImportedOffer | null) => void) {
  const callback = useRef(receive);
  useEffect(() => { callback.current = receive; }, [receive]);
  useEffect(() => {
    if (!enabled) return;
    const accept = (event: Event) => {
      if (!(event instanceof CustomEvent) || typeof event.detail !== 'string' || event.detail.length > 250_000 ||
          document.querySelector('dialog[open]')) return;
      try {
        const draft = JSON.parse(event.detail);
        if (typeof draft?.id !== 'string' || !/^\d{6,20}$/.test(draft.id)) return;
        const url = `https://www.linkedin.com/jobs/view/${draft.id}/`;
        const title = typeof draft.title === 'string' ? draft.title.trim().slice(0, 240) : '';
        const company = typeof draft.company === 'string' ? draft.company.trim().slice(0, 160) : '';
        const description = typeof draft.description === 'string' ? draft.description.trim() : '';
        const offer: ImportedOffer | null = usableOfferDescription(description) && !description.includes('\0') ? {
          ...resolveOfferIdentity({ jobTitle: title, company, jobDescription: description }),
          url, jobDescription: description, platform: 'linkedin', sources: [url], sourceMethod: 'manual',
        } : null;
        callback.current(url, offer);
        event.preventDefault();
      } catch { /* Ignore malformed messages. */ }
    };
    window.addEventListener('matchply:review-linkedin', accept);
    document.documentElement.dataset.matchplyReviewReady = '1';
    return () => {
      window.removeEventListener('matchply:review-linkedin', accept);
      delete document.documentElement.dataset.matchplyReviewReady;
    };
  }, [enabled]);
}
