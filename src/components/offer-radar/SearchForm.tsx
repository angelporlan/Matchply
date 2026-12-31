'use client';

import { useState } from 'react';
import { Bookmark, ChevronDown, ExternalLink, ListPlus, Plus, Search, SlidersHorizontal, X } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { useLanguage } from '@/lib/i18n/LanguageContext';
import { linkedInAlertLinks, receiptLinks } from '@/lib/offer-radar/receipt';
import manifest from '@/assets/employers/manifest.json';
import EmployerDirectory from './EmployerDirectory';
import { CONTRACTS, MAP_URL, MAX_BOARDS, MAX_CHECK, WORKPLACES, defaultCriteria,
  type BoardInput, type RadarCriteria } from '@/lib/offer-radar/types';
import { checkBox, field, label, radarError } from './client';

export const workplaces = {
  es: { any: 'Cualquiera', remote: 'Remoto', hybrid: 'Híbrido', onsite: 'Presencial' },
  en: { any: 'Any', remote: 'Remote', hybrid: 'Hybrid', onsite: 'On site' },
};
export const contracts = {
  es: { any: 'Cualquiera', full_time: 'Jornada completa', part_time: 'Jornada parcial', internship: 'Prácticas', contract: 'Por proyecto', temporary: 'Temporal' },
  en: { any: 'Any', full_time: 'Full time', part_time: 'Part time', internship: 'Internship', contract: 'Contract', temporary: 'Temporary' },
};
const expandable = 'flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm font-semibold text-text [&::-webkit-details-marker]:hidden';
const icon = 'h-4 w-4 shrink-0 stroke-[1.75]';
const arrow = <ChevronDown aria-hidden="true" className={icon + ' ml-auto group-open:rotate-180'} />;

type Props = {
  busy: boolean;
  sources: BoardInput[];
  infoJobs: boolean;
  criteria: RadarCriteria;
  onChange: (value: RadarCriteria) => void;
  search: () => void;
  pin: (name: string) => Promise<boolean>;
};

export function SearchForm({ busy, sources, infoJobs, criteria: c, onChange, search, pin }: Props) {
  const { language } = useLanguage();
  const es = language === 'es';
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const edit = (partial: Partial<RadarCriteria>) => {
    const updated = { ...c, ...partial };
    if (!updated.useMap || !updated.role.trim()) updated.mapSuggestions = false;
    if (!updated.useMap || updated.country.length !== 2 || !['any', 'remote'].includes(updated.workplace)) updated.remoteRegions = false;
    onChange(updated);
  };
  const board = (index: number, patch: Partial<BoardInput>) => edit({
    boards: c.boards.map((entry, pos) => pos === index ? { ...entry, ...patch } : entry),
  });
  const advanced = [c.employers, c.exclude, c.postedDays, c.salaryMin, c.perCompany, c.contract !== 'any'].filter(Boolean).length;
  return <form onSubmit={event => {
    event.preventDefault();
    if (busy) return;
    if (saving) void pin(name.trim()).then(saved => { if (saved) { setSaving(false); setName(''); } });
    else search();
  }}>
    <fieldset disabled={busy} className="min-w-0">
      <legend className="sr-only">{es ? 'Filtros de ofertas' : 'Job filters'}</legend>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={label}>
          {es ? 'Puesto o palabras clave' : 'Job title or keywords'}
          <input id="radar-role" name="role" className={field} autoComplete="off" maxLength={120} required={c.useInfoJobs || (c.useMap && !c.employers)}
            value={c.role} onChange={event => edit({ role: event.target.value })} placeholder={es ? 'Backend, desarrollo web' : 'Backend, web developer'} />
          <span className="text-xs font-normal text-text-muted">{es ? 'Hasta cuatro alternativas separadas por comas.' : 'Up to four alternatives, separated by commas.'}</span>
        </label>
        <label className={label}>
          {es ? 'Ciudad o región' : 'City or region'}
          <input name="location" className={field} autoComplete="off" maxLength={80}
            value={c.location} onChange={event => edit({ location: event.target.value })} placeholder={es ? 'Cualquier ubicación' : 'Any location'} />
        </label>
        <label className={label}>
          {es ? 'País' : 'Country'}
          <input name="country" className={field} autoComplete="off" aria-describedby="radar-country-hint" pattern="[a-zA-Z]{2}" maxLength={2}
            list="radar-countries" value={c.country} onChange={event => edit({ country: event.target.value.toUpperCase() })}
            placeholder={es ? 'Todos los países' : 'All countries'} />
          <datalist id="radar-countries">{['ES', 'PT', 'FR', 'IT', 'DE', 'GB', 'NL', 'IE', 'US', 'MX', 'CO', 'AR', 'CL', 'PE', 'CA', 'BR'].map(code =>
            <option key={code} value={code}>{new Intl.DisplayNames(language, { type: 'region' }).of(code)}</option>)}</datalist>
          <span id="radar-country-hint" className="text-xs font-normal text-text-muted">{es ? 'Usa dos letras, como ES para España.' : 'Use a two-letter code, such as ES for Spain.'}</span>
        </label>
        <label className={label}>
          {es ? 'Modalidad' : 'Workplace'}
          <select name="workplace" className={field} value={c.workplace} onChange={event => edit({ workplace: event.target.value as RadarCriteria['workplace'] })}>
            {(['any', ...WORKPLACES] as const).map(value => <option key={value} value={value}>{workplaces[language][value]}</option>)}
          </select>
        </label>
      </div>
      <details className="group mt-3 border-y border-subtle">
        <summary className={expandable}><SlidersHorizontal aria-hidden="true" className={icon} />
          {es ? 'Más filtros' : 'More filters'}{advanced > 0 && ` (${advanced})`}{arrow}
        </summary>
        <div className="grid gap-3 pb-4 pt-2 sm:grid-cols-2">
          <label className={label + ' sm:col-span-2'}>{es ? 'Solo estas empresas' : 'Only these employers'}
            <input name="employers" className={field} value={c.employers} autoComplete="off" maxLength={120}
              placeholder="Cabify, ClickHouse, Paymentology" onChange={event => edit({ employers: event.target.value })} />
            <span className="text-xs font-normal text-text-muted">{es ? 'Hasta diez nombres separados por comas. Puedes dejar el puesto en blanco.' :
              'Up to ten names separated by commas. You can leave the job title blank.'}</span>
          </label>
          <label className={label + ' sm:col-span-2'}>{es ? 'Excluir del puesto o la empresa' : 'Exclude from title or company'}
            <input name="exclude" className={field} value={c.exclude} autoComplete="off" maxLength={120}
              placeholder={es ? 'Prácticas, senior, ventas' : 'Intern, senior, sales'} onChange={event => edit({ exclude: event.target.value })} />
          </label>
          <label className={label}>{es ? 'Publicación' : 'Date posted'}
            <select className={field} value={c.postedDays} onChange={event => edit({ postedDays: Number(event.target.value) })}>
              <option value="0">{es ? 'Cualquier fecha' : 'Any time'}</option>
              {Array.from(new Set([1, 3, 7, 14, 30, 60, 90, ...(c.postedDays ? [c.postedDays] : [])])).map(days =>
                <option key={days} value={days}>{days === 1 ? (es ? 'Desde ayer' : 'Since yesterday') : es ? `Últimos ${days} días` : `Last ${days} days`}</option>)}
            </select>
          </label>
          <label className={label}>{es ? 'Tipo de empleo' : 'Employment type'}
            <select className={field} value={c.contract} onChange={event => edit({ contract: event.target.value as RadarCriteria['contract'] })}>
              {(['any', ...CONTRACTS] as const).map(value => <option key={value} value={value}>{contracts[language][value]}</option>)}
            </select>
          </label>
          <label className={label}>{es ? 'Que el rango alcance al menos (€/año)' : 'Range must reach at least (€/year)'}
            <input className={field} type="number" min={0} max={2_000_000} value={c.salaryMin || ''} placeholder="40000"
              onChange={event => edit({ salaryMin: Number(event.target.value) })} />
          </label>
          <label className={label}>{es ? 'Máximo por empresa' : 'Limit per company'}
            <input className={field} type="number" min={0} max={100} value={c.perCompany || ''} placeholder={es ? 'Sin límite' : 'No limit'}
              onChange={event => edit({ perCompany: Number(event.target.value) })} />
          </label>
          <p className="text-sm leading-5 text-text-muted sm:col-span-2">
            {es ? 'Si indicas fecha, modalidad, contrato o salario, se excluyen las ofertas que no lo especifican.' :
              'Date, workplace, employment and salary filters exclude listings that omit those details.'}
          </p>
        </div>
      </details>
      <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1">
        <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-sm font-medium">
          <input className={checkBox} type="checkbox" checked={c.defaults} onChange={event => edit({ defaults: event.target.checked })} />
          {es ? `${sources.length} fuentes directas` : `${sources.length} direct sources`}
        </label>
        <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-sm font-medium">
          <input className={checkBox} type="checkbox" checked={c.useMap} aria-describedby="radar-map-hint" onChange={event => edit({ useMap: event.target.checked })} />
          {es ? 'Incluir career-ops Map' : 'Include career-ops Map'}
        </label>
      </div>
      <p id="radar-map-hint" className="text-xs leading-5 text-text-muted">
        {es ? 'Las fuentes directas pueden recibir el código del país o la provincia. Al activar el mapa compartes con ' :
          'Direct sources may receive a country or province code. When you enable the map, you share with '}
        <a className="font-semibold underline underline-offset-2" href={MAP_URL} target="_blank" rel="noreferrer">career-ops Map<ExternalLink aria-hidden="true" className="ml-1 inline h-3 w-3" /></a>
        {es ? ' el puesto, empresas, lugar, modalidad, tipo de empleo y fecha. Tu CV y tu perfil quedan en Matchply.' :
          ' the title, employers, location, workplace, employment type and date. Your resume and profile stay in Matchply.'}
      </p>
      {(infoJobs || c.useInfoJobs) && <label className="mt-1 flex min-h-11 cursor-pointer items-start gap-2 py-2 text-sm">
        <input type="checkbox" className={checkBox + ' mt-0.5'} checked={c.useInfoJobs}
          onChange={event => edit({ useInfoJobs: event.target.checked })} />
        <span>{es ? 'Incluir InfoJobs España' : 'Include InfoJobs Spain'}
          <span className="mt-1 block text-xs leading-5 text-text-muted">{es ? 'Solo se envían los puestos indicados. Selecciona ES o deja el país en blanco.' :
            'Only the job titles you enter are shared. Choose ES or leave the country blank.'}</span>
          {c.useInfoJobs && !infoJobs && <span className="text-warning-text">{es ? 'La conexión está desactivada. Desmarca esta fuente para buscar.' :
            'This connection is disabled. Deselect it to search.'}</span>}
        </span>
      </label>}
      {c.useMap && c.role.trim() && <label className="mt-1 flex min-h-11 cursor-pointer items-start gap-2 py-2 text-sm">
        <input type="checkbox" className={checkBox + ' mt-0.5'} checked={c.mapSuggestions}
          onChange={event => edit({ mapSuggestions: event.target.checked })} />
        <span>{es ? 'Incluir puestos afines sugeridos por Map' : 'Include related jobs suggested by Map'}
          <span className="mt-1 block text-xs leading-5 text-text-muted">{es ? 'Pueden tener otro título. Se mantienen los demás filtros.' :
            'Job titles may differ. All other filters still apply.'}</span>
        </span>
      </label>}
      {c.useMap && c.country.length === 2 && ['any', 'remote'].includes(c.workplace) &&
        <label className="mt-1 flex min-h-11 cursor-pointer items-start gap-2 py-2 text-sm">
          <input type="checkbox" className={checkBox + ' mt-0.5'} checked={c.remoteRegions}
            onChange={event => edit({ remoteRegions: event.target.checked })} />
          <span>{es ? 'Incluir empleos remotos en regiones que abarcan el país elegido' : 'Include remote jobs in regions covering the selected country'}
            <span className="mt-1 block text-xs leading-5 text-text-muted">{es ? 'Map usa el país como lugar de trabajo. Confirma los requisitos de residencia con la empresa.' :
              'Map uses the country as the place you work from. Confirm residence requirements with the employer.'}</span>
          </span>
        </label>}
      <details className="group mt-1">
        <summary className={expandable}>
          <span>{es ? 'Añadir empresas' : 'Add employers'}{c.boards.length > 0 && ` (+${c.boards.length})`}
            <span className="ml-2 inline-block text-xs font-normal text-text-muted">
              {manifest.count.toLocaleString(es ? 'es-ES' : 'en-US')} {es ? 'páginas de empleo' : 'job boards'}
            </span>
          </span>{arrow}
        </summary>
        <div className="space-y-3 pb-3 pt-1">
          <EmployerDirectory boards={c.boards} onAdd={entry => edit({ boards: [...c.boards, entry] })} />
          {c.boards.length > 0 && (c.defaults || c.useMap || c.useInfoJobs) && <Button type="button" variant="secondary"
            onClick={() => edit({ defaults: false, useMap: false, useInfoJobs: false })}>
            {es ? 'Buscar solo en las empresas añadidas' : 'Limit search to added employers'}
          </Button>}
          <details className="border-t border-subtle">
            <summary className="min-h-11 cursor-pointer py-3 text-sm font-medium">
              {es ? 'Ver fuentes directas predeterminadas' : 'View default direct sources'}
            </summary>
            <p className="text-sm leading-6 text-text-muted">{sources.map(source => source.name).join(' · ')}</p>
          </details>
          <p className="text-sm text-text-muted">{es ? 'Añade la página pública de vacantes de una empresa. Se admiten portales de selección y páginas con datos JobPosting.' :
            'Add a public company careers page. Supported sources include recruiting platforms and pages with JobPosting data.'}</p>
          {c.boards.map((entry, index) => <div key={index} className="grid min-w-0 items-end gap-2 sm:grid-cols-[1fr_2fr_auto]">
            <label className={label}>{es ? 'Empresa' : 'Company'}<input className={field} required maxLength={120} value={entry.name}
              onChange={event => board(index, { name: event.target.value })} /></label>
            <label className={label}>{es ? 'Página de empleo' : 'Careers page'}<input type="url" required maxLength={300} placeholder="https://jobs.ashbyhq.com/..." className={field}
              value={entry.url} onChange={event => board(index, { url: event.target.value })} /></label>
            <Button type="button" className="min-w-11" variant="ghost" aria-label={es ? `Quitar fuente ${index + 1}` : `Remove source ${index + 1}`}
              onClick={() => edit({ boards: c.boards.filter((_, position) => position !== index) })}><X className={icon} aria-hidden="true" /></Button>
          </div>)}
          <Button type="button" variant="secondary" disabled={c.boards.length >= MAX_BOARDS} onClick={() => edit({ boards: [...c.boards, { name: '', url: '' }] })}>
            <Plus aria-hidden="true" className={icon} />{es ? 'Añadir página manualmente' : 'Add a board manually'}
          </Button>
        </div>
      </details>
      {!c.defaults && !c.useMap && !c.useInfoJobs && !c.boards.length && <p className="text-sm text-warning-text">{es ? 'Elige una fuente o añade una empresa.' : 'Choose a source or add a company.'}</p>}
      <div className="mt-3 flex flex-wrap items-end gap-2 border-t border-subtle pt-4">
        {saving ? <>
          <label className={label + ' flex-1'}>{es ? 'Nombre de la búsqueda' : 'Search name'}
            <input className={field} value={name} onChange={event => setName(event.target.value)} required maxLength={64} />
          </label>
          <Button key="confirm-search" type="submit" variant="strong" disabled={!name.trim()}>{es ? 'Guardar' : 'Save'}</Button>
          <Button type="button" variant="ghost" onClick={() => setSaving(false)}>{es ? 'Cancelar' : 'Cancel'}</Button>
        </> : <>
          <Button type="submit" className="w-full sm:w-auto" disabled={!c.defaults && !c.useMap && !c.useInfoJobs && !c.boards.length}><Search className={icon} aria-hidden="true" />{es ? 'Buscar ofertas' : 'Find jobs'}</Button>
          <Button key="name-search" type="button" variant="secondary" className="w-full sm:w-auto"
            onClick={event => {
              event.preventDefault();
              setName([c.role, c.employers, c.location, c.country].filter(Boolean).join(' · ').slice(0, 64));
              setSaving(true);
            }}>
            <Bookmark className={icon} aria-hidden="true" />{es ? 'Guardar búsqueda' : 'Save search'}
          </Button>
          <Button type="button" variant="ghost" className="sm:ml-auto" onClick={() => onChange(defaultCriteria)}>{es ? 'Restablecer' : 'Reset'}</Button>
        </>}
      </div>
    </fieldset>
  </form>;
}

export function ImportLinks({ busy, run }: { busy: boolean; run: (links: string[]) => void }) {
  const { language } = useLanguage();
  const es = language === 'es';
  const [links, setLinks] = useState('');
  const [error, setError] = useState('');
  const [reading, setReading] = useState(false);
  const [alertText, setAlertText] = useState('');
  const [notice, setNotice] = useState('');
  const extract = () => {
    setError(''); setNotice('');
    try {
      const clean = linkedInAlertLinks(alertText);
      if (!clean.length) {
        setNotice(es ? 'No encontramos enlaces de ofertas de LinkedIn en el texto.' : 'No LinkedIn job links found in the text.');
        return;
      }
      const next = receiptLinks([links, ...clean].join('\n'));
      setLinks(next.join('\n')); setAlertText('');
      setNotice(es ? `Enlaces en la lista · ${next.length}. Revísalos antes de comprobarlos.` :
        `Links in the list · ${next.length}. Review them before checking.`);
    } catch (issue) { setError(radarError(issue, language)); }
  };
  const read = async (file?: File) => {
    if (!file) return;
    setError(''); setReading(true);
    try {
      if (file.size > 2 * 1024 * 1024) throw new Error('RADAR_LIMIT');
      setLinks(receiptLinks(await file.text()).join('\n'));
    } catch (issue) { setLinks(''); setError(radarError(issue, language)); }
    finally { setReading(false); }
  };
  return <form className="space-y-4" onSubmit={event => {
    event.preventDefault(); setError('');
    try { run(receiptLinks(links)); } catch (issue) { setError(radarError(issue, language)); }
  }}>
    <label className={label}>
      {es ? `Enlaces públicos de ofertas, uno por línea (máx. ${MAX_CHECK})` : `Public job URLs, one per line (up to ${MAX_CHECK})`}
      <textarea className={field} rows={6} required value={links} autoComplete="off" spellCheck={false}
        onChange={event => { setLinks(event.target.value); setError(''); }} placeholder="https://…"/>
    </label>
    <label className={label}>{es ? 'O abre el JSON de scan.mjs o un TXT (2 MB)' : 'Or open a scan.mjs JSON or TXT file (2 MB)'}
      <input type="file" accept=".json,.txt,application/json,text/plain" className="min-h-11 w-full text-sm file:mr-3 file:rounded-lg file:border file:border-control file:bg-surface file:px-3 file:py-2 file:text-text"
        disabled={reading || busy} onChange={event => { void read(event.target.files?.[0]); event.target.value = ''; }} />
    </label>
    <details className="group border-y border-subtle">
      <summary className={expandable}>{es ? 'Pegar una alerta de LinkedIn' : 'Paste a LinkedIn alert'}{arrow}</summary>
      <p className="mb-3 text-sm leading-6 text-text-muted">{es ?
        'El texto se lee en tu dispositivo. Extraemos únicamente los identificadores de las ofertas para crear enlaces públicos sin seguimiento.' :
        'Your device reads the text. We extract only job IDs to create public links without tracking.'}</p>
      <label className={label}>{es ? 'Texto de la alerta' : 'Alert text'}
        <textarea rows={3} className={field} autoComplete="off" spellCheck={false} value={alertText}
          maxLength={2 * 1024 * 1024} onChange={event => { setAlertText(event.target.value); setNotice(''); }}
          onPaste={event => {
            const html = event.clipboardData.getData('text/html');
            if (!html || html.length > 2 * 1024 * 1024) return;
            // Some mail clients put the URLs only in the rich clipboard format.
            try {
              const found = linkedInAlertLinks(html);
              if (!found.length) return;
              event.preventDefault();
              setAlertText(found.join('\n')); setNotice('');
            } catch { /* Let the plain text paste through for manual review. */ }
          }} />
      </label>
      <Button type="button" className="my-3" variant="secondary" disabled={reading || busy || !alertText.trim()} onClick={extract}>
        {es ? 'Extraer enlaces' : 'Extract links'}
      </Button>
      {notice && <p role="status" className="mb-3 text-sm">{notice}</p>}
    </details>
    <p className="text-sm leading-6 text-text-muted">{es ? 'El archivo se lee en tu dispositivo. Solo se envían los enlaces de la lista. Verás los anuncios abiertos con puesto y empresa identificables antes de guardar nada en tu tablero.' :
      'Your device reads the file. Only the listed URLs are sent. Review open jobs with an identifiable title and company before adding anything to your board.'}</p>
    {error && <p role="alert" className="text-sm text-danger-text">{error}</p>}
    <Button type="submit" disabled={reading || busy || !links.trim()}><ListPlus className={icon} aria-hidden="true" />{es ? 'Comprobar enlaces' : 'Check links'}</Button>
  </form>;
}
