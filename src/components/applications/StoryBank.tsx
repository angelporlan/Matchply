'use client';

import { useId, useRef, useState } from 'react';
import { getInterviewStories } from '@/app/dashboard/applications/form-actions';
import { Button } from '@/components/ui/Button';
import { STORY_FIELDS, type Story, type StoryPage } from '@/lib/application-prep';
import { userErrorMessage } from '@/lib/user-errors';

type Props = { offerId: string; es: boolean; hasText: boolean; onChoose: (story: Story) => void };

export default function StoryBank({ offerId, es, hasText, onChoose }: Props) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [data, setData] = useState<StoryPage>();
  const [query, setQuery] = useState('');
  const [applied, setApplied] = useState('');
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const request = useRef(0);
  const id = useId();
  const load = async (page: number, search: string) => {
    const sequence = ++request.current;
    setOpen(true); setBusy(true); setError(''); setCopied(false);
    try {
      const result = await getInterviewStories(offerId, page, search);
      if (sequence !== request.current) return;
      if (!result.success) { setError(userErrorMessage(result, es ? 'es' : 'en')); return; }
      setData(result.value); setApplied(search);
    } catch (issue) {
      if (sequence === request.current) setError(userErrorMessage(issue, es ? 'es' : 'en'));
    } finally { if (sequence === request.current) setBusy(false); }
  };
  const close = () => {
    request.current++;
    setOpen(false); setBusy(false); setData(undefined); setQuery(''); setApplied(''); setError('');
  };
  return <div className="space-y-2 text-sm leading-6">
    <Button type="button" id={id} size="sm" variant="secondary" aria-expanded={open} aria-controls={id + '-answers'}
      onClick={() => open ? close() : load(1, '')}>
      {open ? (es ? 'Cerrar respuestas anteriores' : 'Close previous answers') :
        (es ? 'Reutilizar una respuesta' : 'Reuse an answer')}
    </Button>
    {copied && <p role="status">{es ? 'Respuesta copiada. Adáptala a esta pregunta y guarda la preparación.' :
      'Answer copied. Adapt it to this question and save your preparation.'}</p>}
    <div hidden={!open} id={id + '-answers'} className="space-y-3 rounded-xl border border-subtle p-4">
      <p className="max-w-prose text-text-muted">{es ?
        'Busca en tus otras candidaturas, incluidas las archivadas. Al copiar solo cambia la respuesta de este borrador.' :
        'Search your other applications, including archived ones. Copying changes only the answer in this draft.'}</p>
      <div className="flex flex-wrap items-end gap-2">
        <label className="min-w-0 flex-auto font-semibold">{es ? 'Empresa, puesto o pregunta' : 'Company, role or question'}
          <input type="search" maxLength={100} value={query} onChange={event => setQuery(event.target.value)}
            onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); if (!busy) void load(1, query); } }}
            className="mt-1 block min-h-11 w-full rounded-lg border border-control bg-canvas px-3 text-base font-normal focus-visible:ring-2 focus-visible:ring-focus sm:text-sm" />
        </label>
        <Button type="button" variant="secondary" disabled={busy} onClick={() => load(1, query)}>{es ? 'Buscar' : 'Search'}</Button>
      </div>
      {busy && <p role="status">{es ? 'Buscando respuestas…' : 'Finding answers…'}</p>}
      {error && <p role="alert" className="text-danger-text">{error}</p>}
      {!busy && !error && data && <>
        {!data.rows.length && <p role="status">{es ? 'No se encontraron respuestas guardadas.' : 'No saved answers found.'}</p>}
        {data.rows.map(({ title, company, story }, index) => <details className="border-t border-subtle [overflow-wrap:anywhere]" key={index + story.question}>
          <summary className="min-h-11 cursor-pointer py-3">
            <strong>{company} · {title}</strong><span className="block">{story.question}</span>
          </summary>
          <p className="mb-3 max-w-prose whitespace-pre-wrap">{STORY_FIELDS.map(field => story[field]).filter(Boolean).join('\n\n')}</p>
          <Button type="button" size="sm" variant="secondary" onClick={() => {
            if (hasText && !window.confirm(es ? '¿Sustituir la respuesta de este borrador?' : 'Replace the answer in this draft?')) return;
            onChoose(story); close(); setCopied(true); document.getElementById(id)?.focus();
          }}>{es ? 'Usar esta respuesta' : 'Use this answer'}</Button>
        </details>)}
        {(data.hasMore || data.page > 1) && <div className="flex flex-wrap items-center gap-2">
          <Button type="button" size="sm" variant="secondary" disabled={data.page <= 1} onClick={() => load(data.page - 1, applied)}>
            {es ? 'Anterior' : 'Previous'}</Button>
          <span>{data.page}</span>
          <Button type="button" size="sm" variant="secondary" disabled={!data.hasMore} onClick={() => load(data.page + 1, applied)}>
            {es ? 'Siguiente' : 'Next'}</Button>
        </div>}
      </>}
    </div>
  </div>;
}
