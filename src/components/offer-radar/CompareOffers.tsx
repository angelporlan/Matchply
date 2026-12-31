'use client';

import { createPortal } from 'react-dom';
import { ArrowUpRight, Loader2, Plus, X } from 'lucide-react';
import { Button, ButtonLink } from '@/components/ui/Button';
import { useLanguage } from '@/lib/i18n/LanguageContext';
import { displayDate } from './client';
import { CheckBadge } from './LinkCheck';
import { type PreviewProps, RequirementQuotes, useJobInspections } from './OfferPreview';
import { contracts, workplaces } from './SearchForm';

const icon = 'h-4 w-4 shrink-0 stroke-[1.75]';
const priority = { active: 0, unknown: 1, expired: 2 };

export default function CompareOffers({ items, canSave, onClose, onSave }: PreviewProps) {
  const { language } = useLanguage();
  const es = language === 'es';
  const { dialog, inspections } = useJobInspections(items);
  const checked = inspections.filter(row => row.detail).map(row => row.item);
  const dismiss = () => { dialog.current?.close(); onClose(checked); };
  const ordered = [...inspections].sort((a, b) =>
    priority[a.detail?.check.status ?? 'unknown'] - priority[b.detail?.check.status ?? 'unknown'] ||
    (b.detail?.keywords?.shared.length ?? 0) - (a.detail?.keywords?.shared.length ?? 0));
  return createPortal(<dialog ref={dialog} aria-labelledby="compare-title" onCancel={event => { event.preventDefault(); dismiss(); }}
    onClick={event => { if (event.target === event.currentTarget) dismiss(); }}
    className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-6xl overflow-hidden rounded-xl border border-subtle bg-surface p-0 text-text shadow-dialog backdrop:bg-black/60 backdrop:backdrop-blur-sm">
    <div className="flex max-h-[calc(100dvh-2.25rem)] flex-col [overflow-wrap:anywhere]">
      <header className="flex items-start gap-3 border-b border-subtle px-4 py-3 sm:px-6 sm:py-4">
        <div className="min-w-0 flex-1">
          <h2 className="font-display text-xl font-bold" id="compare-title">{es ? 'Comparar ofertas' : 'Compare jobs'}</h2>
          <p className="mt-1 text-sm leading-5 text-text-muted">{es ?
            'Primero las abiertas y, a igual estado, las que comparten más términos con tu CV base. Solo gastas una plaza al guardar.' :
            'Open jobs first, then those with more terms in common with your base resume. Only saving a new job uses a slot.'}</p>
        </div>
        <Button className="min-h-11 min-w-11 px-2" variant="ghost" aria-label={es ? 'Cerrar comparación' : 'Close comparison'} onClick={dismiss}>
          <X className={icon} aria-hidden="true" />
        </Button>
      </header>
      <div tabIndex={0} role="region" aria-label={es ? 'Ofertas seleccionadas' : 'Selected jobs'}
        className="min-h-0 overflow-y-auto overscroll-contain p-4 text-sm leading-6 sm:p-6">
        {!inspections.length ? <p role="status" className="inline-flex items-center gap-2">
          <Loader2 className={icon + ' motion-safe:animate-spin'} aria-hidden="true" />
          {es ? 'Comprobando los anuncios originales…' : 'Checking the original postings…'}
        </p> : <div className={`grid gap-4 ${items.length === 2 ? 'md:grid-cols-2' : 'lg:grid-cols-3'}`}>
          {ordered.map(({ item, detail, error }) => {
            const terms = detail?.keywords;
            return <article key={item.id} className="flex min-w-0 flex-col gap-3 rounded-lg border border-subtle p-4">
              <div>
                <p className="font-semibold text-text-muted">{item.company}</p>
                <h3 className="font-display text-lg font-bold leading-6">
                  <a className="rounded hover:underline focus-visible:outline-focus" href={item.url} target="_blank" rel="noopener noreferrer">
                    {item.title}<ArrowUpRight aria-hidden="true" className={icon + ' ml-1 inline'} />
                    <span className="sr-only">{es ? ' (abre el original)' : ' (open original)'}</span>
                  </a>
                </h3>
              </div>
              {error && <p className="text-danger-text" role="alert">{error}</p>}
              {detail && <div><CheckBadge check={detail.check} /></div>}
              <div>
                <p>{[item.location, item.workplace && workplaces[language][item.workplace],
                  item.contract && contracts[language][item.contract]].filter(Boolean).join(' · ')}</p>
                {item.remoteRegion && <p className="text-text-muted">{es ? 'Confirma la residencia exigida' : 'Check residency requirements'}</p>}
                <p className="font-semibold">{item.salary ? (es ? item.salary : item.salary.replace(' / año', ' / year')) :
                  (es ? 'Salario sin indicar' : 'Salary not listed')}</p>
                <p className="text-text-muted">{item.closingDate ? (es ? 'Cierre ' : 'Closes ') + displayDate(item.closingDate, es, true) :
                  (es ? 'Sin fecha de cierre' : 'No closing date listed')}</p>
              </div>
              {terms && <dl className="space-y-2 border-t border-subtle pt-3">
                {terms.hasBase && <div>
                  <dt className="font-semibold">{es ? 'En tu CV base' : 'In your base resume'} ({terms.shared.length})</dt>
                  <dd>{terms.shared.join(' · ') || (es ? 'Ninguna coincidencia' : 'No shared terms')}</dd>
                </div>}
                {!!terms.other.length && <div>
                  <dt className="font-semibold">{!terms.hasBase ? (es ? 'En la oferta' : 'In the posting') :
                    (es ? 'Sin mención en tu CV base' : 'Not mentioned in your base resume')}</dt>
                  <dd>{terms.other.join(' · ')}</dd>
                </div>}
              </dl>}
              {detail && <RequirementQuotes detail={detail} />}
              <div className="mt-auto">
                {item.offerId ? <ButtonLink variant="secondary" href={`/dashboard/applications/offer/${item.offerId}`}>
                  {es ? 'Ver candidatura' : 'View application'}</ButtonLink>
                  : !item.dismissed && detail?.check.status === 'active' && <Button disabled={!canSave} onClick={() => {
                    dialog.current?.close(); onSave(item, checked);
                  }}><Plus className={icon} aria-hidden="true" />{canSave ? (es ? 'Guardar en Interesado' : 'Save to Interested') :
                    (es ? 'Sin plazas disponibles' : 'No slots left')}<span className="sr-only"> · {item.company}</span></Button>}
              </div>
            </article>;
          })}
        </div>}
        <p className="mt-4 text-xs leading-5 text-text-muted">{es ?
          'Las coincidencias son menciones de palabras. Revisa las condiciones y los requisitos completos en el anuncio original.' :
          'Matches are keyword mentions. Review full terms and requirements in the original posting.'}</p>
      </div>
    </div>
  </dialog>, document.body);
}
