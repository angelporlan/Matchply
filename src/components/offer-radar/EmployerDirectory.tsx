'use client';

import { useEffect, useState } from 'react';
import { Check, Plus } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { useLanguage } from '@/lib/i18n/LanguageContext';
import { MAX_BOARDS, type BoardInput, type BoardLookup } from '@/lib/offer-radar/types';
import { field, label, radarError, radarRequest } from './client';

type Props = {
  boards: BoardInput[];
  onAdd: (board: BoardInput) => void;
};

export default function EmployerDirectory({ boards, onAdd }: Props) {
  const { language } = useLanguage();
  const es = language === 'es';
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<BoardLookup | null>(null);
  const [error, setError] = useState('');
  const term = query.trim();
  useEffect(() => {
    setData(null);
    setError('');
    if (term.length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void radarRequest<BoardLookup>({ directory: term, page: String(page) }, undefined, controller.signal)
        .then(value => { if (!controller.signal.aborted) setData(value); })
        .catch(issue => { if (!controller.signal.aborted) setError(radarError(issue, language)); });
    }, 350);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [term, page, language]);
  const full = boards.length >= MAX_BOARDS;
  return <section className="min-w-0 space-y-3">
    <label className={label}>
      {es ? 'Buscar empresa en el directorio' : 'Find an employer in the directory'}
      <input type="search" className={field} maxLength={120} value={query} autoComplete="off" placeholder="Telefónica, Vercel…"
        onChange={event => { setQuery(event.target.value); setPage(1); setData(null); }}
        onKeyDown={event => { if (event.key === 'Enter') event.preventDefault(); }} />
      <span className="text-xs font-normal leading-5 text-text-muted">
        {es ? 'Escribe al menos dos letras. Solo se consultarán las páginas elegidas al buscar ofertas. Puedes añadir hasta 20.' :
          'Type at least two letters. Selected boards are contacted when you search for jobs. Add up to 20.'}
      </span>
    </label>
    <div role="status" className="text-sm text-text-muted empty:hidden">
      {error || (term.length >= 2 && (!data ? (es ? 'Buscando empresas…' : 'Looking up employers…') :
        !data.total ? (es ? 'Sin coincidencias. Puedes añadir el enlace manualmente.' : 'No matches. Add the link manually below.') :
          (es ? `Páginas encontradas · ${data.total}` : `Matching boards · ${data.total}`)))}
    </div>
    {!!data?.boards.length && <ul className="divide-y divide-subtle rounded-lg border border-subtle px-3">
      {data.boards.map(({ name, url, provider }) => {
        const selected = boards.some(board => board.url.replace(/\/$/, '') === url.replace(/\/$/, ''));
        const Icon = selected ? Check : Plus;
        const action = selected ? (es ? 'Añadida' : 'Added') : (es ? 'Añadir' : 'Add');
        return <li key={url} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
          <div className="min-w-0 flex-1 basis-36 [overflow-wrap:anywhere]">
            <p className="font-semibold">{name}</p>
            <p className="text-xs leading-5 text-text-muted">{provider} · {url.replace('https://', '')}</p>
          </div>
          <Button type="button" className="min-h-11" size="sm" variant="ghost" disabled={selected || full}
            aria-label={action + ' · ' + name + ' · ' + provider} onClick={() => onAdd({ name, url })}>
            <Icon className="h-4 w-4 stroke-[1.75]" aria-hidden="true" />{action}
          </Button>
        </li>;
      })}
    </ul>}
    {data && data.pages > 1 && <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
      <Button type="button" variant="ghost" disabled={page === 1} onClick={() => setPage(page - 1)}>{es ? 'Anterior' : 'Previous'}</Button>
      <span>{page} / {data.pages}</span>
      <Button type="button" variant="ghost" disabled={page >= data.pages} onClick={() => setPage(page + 1)}>{es ? 'Siguiente' : 'Next'}</Button>
    </div>}
    <p className="text-xs leading-5 text-text-muted">
      {es ? 'Directorio adaptado del registro de empresas de los colaboradores de career-ops. ' :
        'Directory adapted from the employer registry by the career-ops contributors. '}
      <a href="/employer-directory-credits.txt" className="font-semibold underline underline-offset-2" target="_blank" rel="noreferrer">
        {es ? 'CC BY 4.0 y créditos' : 'CC BY 4.0 and credits'}
      </a>
    </p>
  </section>;
}
