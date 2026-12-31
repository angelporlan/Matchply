'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowUpRight, Loader2, Plus, X } from 'lucide-react';
import { Button, ButtonLink } from '@/components/ui/Button';
import { useLanguage } from '@/lib/i18n/LanguageContext';
import type { RadarPreview, RadarRow } from '@/lib/offer-radar/types';
import { displayDate, radarError, radarRequest } from './client';
import { CheckBadge } from './LinkCheck';

const icon = 'h-4 w-4 shrink-0 stroke-[1.75]';
type Inspection = { item: RadarRow; detail?: RadarPreview; error?: string };

/** Both dialogs inspect only the exact jobs the user selected. */
export function useJobInspections(items: RadarRow[]) {
  const { language } = useLanguage();
  const dialog = useRef<HTMLDialogElement>(null);
  const [inspections, setInspections] = useState<Inspection[]>([]);
  useEffect(() => {
    const node = dialog.current;
    const controller = new AbortController();
    const previous = document.body.style.overflow;
    node?.showModal();
    document.body.style.overflow = 'hidden';
    const inspect = async (item: RadarRow): Promise<Inspection> => {
      try {
        const detail = await radarRequest<RadarPreview>({}, { action: 'preview', id: item.id }, controller.signal);
        return { item: { ...item, check: detail.check, publishedAt: detail.publishedAt ?? item.publishedAt,
          closingDate: detail.closingDate ?? item.closingDate }, detail };
      } catch (issue) { return { item, error: radarError(issue, language) }; }
    };
    // Strict Mode can mount and immediately dispose the dialog. Only the live
    // instance should spend the user's preview quota or contact a job board.
    queueMicrotask(() => {
      if (controller.signal.aborted) return;
      void Promise.all(items.map(inspect)).then(data => { if (!controller.signal.aborted) setInspections(data); });
    });
    return () => {
      controller.abort();
      node?.close();
      document.body.style.overflow = previous;
    };
  }, [items, language]);
  return { dialog, inspections };
}

export function RequirementQuotes({ detail }: { detail: RadarPreview }) {
  const es = useLanguage().language === 'es';
  return <>
    {!!detail.languages?.length && <section>
      <h3 className="mb-1 font-display text-base font-semibold">{es ? 'Idiomas que pide la empresa' : 'Language requirements'}</h3>
      {detail.languages.map(text => <blockquote key={text} className="mb-2 border-l-2 border-control pl-3">{text}</blockquote>)}
    </section>}
    {!!detail.workAuthorization?.length && <section>
      <h3 className="mb-1 font-display text-base font-semibold">{es ? 'Permiso de trabajo y visados' : 'Work authorization and visas'}</h3>
      {detail.workAuthorization.map(text => <blockquote key={text} className="mb-2 border-l-2 border-control pl-3">{text}</blockquote>)}
    </section>}
  </>;
}

export type PreviewProps = {
  items: RadarRow[];
  canSave: boolean;
  onClose: (checked: RadarRow[]) => void;
  onSave: (item: RadarRow, checked: RadarRow[]) => void;
};

export default function OfferPreview({ items, canSave, onClose, onSave }: PreviewProps) {
  const es = useLanguage().language === 'es';
  const { dialog, inspections } = useJobInspections(items);
  const { item, detail, error } = inspections[0] ?? { item: items[0] };
  const dismiss = () => { dialog.current?.close(); onClose(detail ? [item] : []); };
  const keywords = detail?.keywords;
  const save = detail?.check.status === 'active' && !item.offerId && !item.dismissed;
  return createPortal(<dialog ref={dialog} aria-labelledby="radar-preview-title" onCancel={event => { event.preventDefault(); dismiss(); }}
    onClick={event => { if (event.target === event.currentTarget) dismiss(); }}
    className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-2xl overflow-hidden rounded-xl border border-subtle bg-surface p-0 text-text shadow-dialog backdrop:bg-black/60 backdrop:backdrop-blur-sm">
    <div className="flex max-h-[calc(100dvh-2.25rem)] flex-col [overflow-wrap:anywhere]">
      <header className="flex items-start gap-3 border-b border-subtle px-4 py-3 sm:px-6 sm:py-4">
        <div className="min-w-0 flex-1">
          <h2 className="line-clamp-3 font-display text-xl font-bold" id="radar-preview-title">{item.title}</h2>
          <p className="mt-1 line-clamp-2 text-sm text-text-muted">{[item.company, item.location].filter(Boolean).join(' · ')}</p>
        </div>
        <Button className="min-h-11 min-w-11 px-2" variant="ghost" aria-label={es ? 'Cerrar oferta' : 'Close job'} onClick={dismiss}>
          <X className={icon} aria-hidden="true" />
        </Button>
      </header>
      <div className="min-h-0 space-y-4 overflow-y-auto overscroll-contain px-4 py-5 text-sm leading-6 sm:px-6" tabIndex={0}
        role="region" aria-label={es ? 'Contenido de la oferta' : 'Job details'}>
        {!detail && !error && <p className="flex items-center gap-2" role="status"><Loader2 className={icon + ' motion-safe:animate-spin'} aria-hidden="true" />
          {es ? 'Comprobando el anuncio original…' : 'Checking the original posting…'}</p>}
        {error && <p className="text-danger-text" role="alert">{error}</p>}
        {detail && <div role="status"><CheckBadge check={detail.check} /></div>}
        {detail && (item.publishedAt || item.closingDate) && <p className="text-sm text-text-muted">
          {[item.publishedAt && (es ? 'Publicada el ' : 'Posted ') + displayDate(item.publishedAt, es, true),
            item.closingDate && (es ? 'Cierre ' : 'Closes ') + displayDate(item.closingDate, es, true)].filter(Boolean).join(' · ')}
        </p>}
        {detail && !detail.description && <p>{detail.check.status === 'expired' ?
          (es ? 'Este anuncio ha cerrado. Puedes comprobarlo de nuevo si la empresa lo vuelve a abrir.' : 'This posting is closed. Check again if the employer reopens it.') :
          (es ? 'No pudimos verificar el anuncio. Abre la página original para revisarlo.' : 'We could not verify the posting. Open the original to review it.')}</p>}
        {keywords && !!(keywords.shared.length + keywords.other.length) && <section className="space-y-2 rounded-lg border border-subtle bg-surface-muted p-4">
          <h3 className="font-display text-base font-semibold">{es ? 'Herramientas y competencias' : 'Tools and skills'}</h3>
          {!!keywords.shared.length && <p><strong className="font-semibold">{es ? 'En la oferta y en tu CV base' : 'In the posting and your base resume'}</strong>
            <span className="block">{keywords.shared.join(' · ')}</span></p>}
          {!!keywords.other.length && <p><strong className="font-semibold">{!keywords.hasBase ? (es ? 'En la oferta' : 'In the posting') :
            (es ? 'Sin mención en tu CV base' : 'Not mentioned in your base resume')}</strong>
            <span className="block">{keywords.other.join(' · ')}</span></p>}
          <p className="text-xs leading-5 text-text-muted">{keywords.hasBase ?
            (es ? 'Comparamos palabras del anuncio con tu CV base en Matchply. Comprueba en el texto cuáles son obligatorias.' :
              'We compare terms from the posting with your base resume in Matchply. Check the text to see which are required.') :
            (es ? 'Guarda un CV base para comparar las menciones.' : 'Save a base resume to compare mentions.')}</p>
        </section>}
        {detail && <RequirementQuotes detail={detail} />}
        {detail?.description && <section>
          <h3 className="mb-2 font-display text-base font-semibold">{es ? 'Texto del anuncio' : 'Job posting'}</h3>
          <p className="whitespace-pre-line">{detail.description}</p>
        </section>}
      </div>
      <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-subtle px-4 py-3 sm:px-6">
        <a className="inline-flex min-h-11 items-center gap-1 rounded text-sm font-semibold underline underline-offset-2 focus-visible:outline-focus"
          href={item.url} target="_blank" rel="noopener noreferrer">{es ? 'Ver original' : 'Open original'}<ArrowUpRight aria-hidden="true" className={icon} /></a>
        {item.offerId ? <ButtonLink variant="secondary" href={`/dashboard/applications/offer/${item.offerId}`}>{es ? 'Ver candidatura' : 'View application'}</ButtonLink>
          : save && <Button disabled={!canSave} onClick={() => { dialog.current?.close(); onSave(item, [item]); }}>
            <Plus className={icon} aria-hidden="true" />{canSave ? (es ? 'Guardar en Interesado' : 'Save to Interested') :
              (es ? 'Sin plazas disponibles' : 'No slots left')}
          </Button>}
      </footer>
    </div>
  </dialog>, document.body);
}
