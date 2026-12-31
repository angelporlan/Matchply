'use client';

import { useState } from 'react';
import { ListPlus } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { useLanguage } from '@/lib/i18n/LanguageContext';
import { linkedInAlertLinks, MAX_RECEIPT_BYTES, receiptBatches, receiptLinks } from '@/lib/offer-radar/receipt';
import { MAX_CHECK, MAX_RESULTS, RadarError } from '@/lib/offer-radar/types';
import { arrow, expandable } from './SearchForm';
import { field, label, radarError } from './client';

const icon = 'h-4 w-4 shrink-0 stroke-[1.75]';
type Batch = { text: string; checked: boolean };
const batch = (text: string): Batch => ({ text, checked: false });

export function ImportLinks({ busy, run }: { busy: boolean; run: (links: string[]) => Promise<boolean> }) {
  const { language } = useLanguage();
  const es = language === 'es';
  const [batches, setBatches] = useState<Batch[]>([batch('')]);
  const [index, setIndex] = useState(0);
  const current = batches[index];
  const links = current.text;
  const checked = batches.filter(entry => entry.checked).length;
  const [error, setError] = useState('');
  const [reading, setReading] = useState(false);
  const [alertText, setAlertText] = useState('');
  const [notice, setNotice] = useState('');
  const disabled = busy || reading;
  const move = (next: number) => { setIndex(next); setError(''); setNotice(''); };
  const edit = (value: string) => {
    setBatches(entries => entries.map((entry, i) => i === index ? batch(value) : entry));
    setError(''); setNotice('');
  };
  const prepare = (chunks: string[][]) => {
    setBatches(chunks.map(chunk => batch(chunk.join('\n'))));
    move(0);
    if (chunks.length > 1) setNotice(es ? 'Revisa cada lote y elige cuál comprobar.' : 'Review each batch and choose which one to check.');
  };
  const extract = () => {
    setError(''); setNotice('');
    try {
      const clean = linkedInAlertLinks(alertText);
      if (!clean.length) {
        setNotice(es ? 'No encontramos enlaces de ofertas de LinkedIn en el texto.' : 'No LinkedIn job links found in the text.');
        return;
      }
      const next = receiptLinks([links, ...clean].join('\n'));
      if (next.length > MAX_CHECK) {
        if (batches.length > 1) throw new RadarError('RADAR_LIMIT');
        prepare(receiptBatches(next.join('\n')));
      } else edit(next.join('\n'));
      setAlertText('');
      setNotice(es ? `Enlaces en la lista · ${next.length}. Revísalos antes de comprobarlos.` :
        `Links in the list · ${next.length}. Review them before checking.`);
    } catch (issue) { setError(radarError(issue, language)); }
  };
  const read = async (file?: File) => {
    if (!file) return;
    setError(''); setReading(true);
    try {
      if (file.size > MAX_RECEIPT_BYTES) throw new RadarError('RADAR_FILE_LIMIT');
      prepare(receiptBatches(await file.text()));
    } catch (issue) { setError(radarError(issue, language)); }
    finally { setReading(false); }
  };
  const submit = async () => {
    if (disabled) return;
    setError(''); setNotice('');
    try {
      const chunks = receiptBatches(links);
      if (chunks.length > 1) {
        if (batches.length > 1) throw new RadarError('RADAR_LIMIT');
        prepare(chunks);
        return;
      }
      if (await run(chunks[0])) {
        setBatches(entries => entries.map(entry => entry === current ? { text: chunks[0].join('\n'), checked: true } : entry));
      }
    } catch (issue) { setError(radarError(issue, language)); }
  };
  return <form className="space-y-4" onSubmit={event => { event.preventDefault(); void submit(); }}>
    {batches.length > 1 && <div className="flex flex-wrap items-end gap-3">
      <label className={label}>
        {es ? 'Lote de enlaces' : 'Link batch'}
        <select className={field} disabled={disabled} value={index} onChange={event => move(Number(event.target.value))}>
          {batches.map((entry, i) => <option key={i} value={i}>
            {es ? `${i + 1} de ${batches.length}` : `${i + 1} of ${batches.length}`}
            {entry.checked && (es ? ' · Comprobado' : ' · Checked')}
          </option>)}
        </select>
      </label>
      <p className="py-2 text-sm text-text-muted" role="status">{es ?
        `${checked} de ${batches.length} lotes comprobados` : `${checked} of ${batches.length} batches checked`}</p>
    </div>}
    {notice && <p role="status" className="text-sm">{notice}</p>}
    <label className={label}>
      {es ? `Enlaces públicos de ofertas, uno por línea (${MAX_CHECK} por lote)` : `Public job URLs, one per line (${MAX_CHECK} per batch)`}
      <textarea className={field} rows={6} required value={links} autoComplete="off" spellCheck={false} readOnly={disabled}
        maxLength={MAX_RECEIPT_BYTES} onChange={event => edit(event.target.value)} placeholder="https://…"/>
    </label>
    <label className={label}>{es ? `O abre el JSON de scan.mjs o un TXT (2 MB, hasta ${MAX_RESULTS} enlaces)` : `Or open a scan.mjs JSON or TXT file (2 MB, up to ${MAX_RESULTS} links)`}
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
    </details>
    <p className="text-sm leading-6 text-text-muted">{es ? 'El archivo se lee en tu dispositivo. Solo se envían los enlaces del lote que compruebes. Si sales de esta página tendrás que abrir el archivo de nuevo. Los resultados permanecerán en el historial.' :
      'Your device reads the file. Only URLs in the batch you check are sent. If you leave this page, reopen the file to continue. Results remain in your history.'}</p>
    {error && <p role="alert" className="text-sm text-danger-text">{error}</p>}
    <div className="flex flex-wrap gap-2">
      <Button type="submit" disabled={disabled || !links.trim()}><ListPlus className={icon} aria-hidden="true" />{es ? 'Comprobar enlaces' : 'Check links'}</Button>
      {batches.length > 1 && <Button type="button" variant="secondary" disabled={disabled || checked === batches.length}
        onClick={() => {
          const next = batches.findIndex((entry, i) => i > index && !entry.checked);
          move(next >= 0 ? next : batches.findIndex(entry => !entry.checked));
        }}>{es ? 'Siguiente lote pendiente' : 'Next unchecked batch'}</Button>}
    </div>
  </form>;
}
