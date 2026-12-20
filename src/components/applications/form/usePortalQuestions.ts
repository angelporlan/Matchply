'use client';

import { useEffect, useState } from 'react';
import { manualOnly, sanitizeQuestions, type FormQuestion } from '@/lib/application-form/questions';

export function usePortalQuestions({ id, url }: { id: string; url: string | null }, onOpen?: (open: boolean) => void) {
  const [portalQuestions, setPortalQuestions] = useState<FormQuestion[] | null>(null);
  useEffect(() => {
    if (!url) return;
    // The optional popup can send labels to this exact open job. This event never returns answers.
    const receive = (event: Event) => {
      if (!(event instanceof CustomEvent) || typeof event.detail !== 'string' || event.detail.length > 200_000) return;
      try {
        const input = JSON.parse(event.detail);
        if (input?.offerId !== id || input.url !== url) return;
        const questions = sanitizeQuestions(input.questions).filter(row => !manualOnly(row.question));
        if (!questions.length) return;
        setPortalQuestions(questions);
        onOpen?.(true);
        event.preventDefault();
      } catch { /* Leave existing edits alone for malformed input. */ }
    };
    window.addEventListener('matchply:prepare-questions', receive);
    return () => window.removeEventListener('matchply:prepare-questions', receive);
  }, [id, url, onOpen]);
  return { portalQuestions, clearPortalQuestions: () => setPortalQuestions(null) };
}
