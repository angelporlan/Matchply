import type { Language } from '@/lib/i18n/types';
import { MAX_CHECK, MAX_RESULTS, MAX_SAVE, type RadarJobView, type RadarProgress } from '@/lib/offer-radar/types';

export async function radarRequest<T>(params: Record<string, string> = {}, body?: object, signal?: AbortSignal): Promise<T> {
  const query = new URLSearchParams(params);
  const timeout = AbortSignal.timeout(20_000);
  const response = await fetch('/api/offers/radar' + (query.size ? '?' + query.toString() : ''), {
    method: body ? 'POST' : 'GET', cache: 'no-store', signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    ...(body && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(response.status === 429 ? 'RATE_LIMITED' : result.code || 'RADAR_UNAVAILABLE');
  return result as T;
}

function delay(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const stop = () => { clearTimeout(timer); reject(signal.reason); };
    const timer = setTimeout(() => { signal.removeEventListener('abort', stop); resolve(); }, ms);
    signal.addEventListener('abort', stop, { once: true });
    if (signal.aborted) stop();
  });
}

export async function followRadar(initial: RadarJobView, signal: AbortSignal, update: (job: RadarJobView) => void) {
  let job = initial;
  let failures = 0;
  const start = Date.now();
  update(job);
  while (job.status === 'queued' || job.status === 'running') {
    if (Date.now() - start > 6 * 60_000) throw new Error('RADAR_SLOW');
    await delay(document.hidden ? 4000 : failures ? 2500 : 1250, signal);
    try {
      job = await radarRequest<RadarJobView>({ jobId: job.id }, undefined, signal);
      signal.throwIfAborted();
      update(job);
      failures = 0;
    } catch (error) {
      signal.throwIfAborted();
      if (++failures > 2) throw error;
    }
  }
  if (job.status !== 'completed') throw new Error('RADAR_UNAVAILABLE');
  return job;
}

export function radarError(error: unknown, lang: Language) {
  const es = lang === 'es';
  switch (error instanceof Error ? error.message : error) {
    case 'RADAR_FILE_LIMIT': return es ? `El archivo admite hasta ${MAX_RESULTS} enlaces únicos y 2 MB.` : `Files can contain up to ${MAX_RESULTS} unique URLs and 2 MB.`;
    case 'RADAR_EMPTY_FILE': return es ? 'El archivo no contiene enlaces nuevos de ofertas.' : 'The file contains no new job links.';
    case 'RADAR_INVALID': return es ? 'Revisa los filtros y el formato de los enlaces. Evita datos de contacto.' : 'Review your filters and links. Leave out contact details.';
    case 'RADAR_MAP_QUERY': return es ? 'Indica un puesto o empresas para consultar Map. Usa hasta diez palabras por puesto, incluida la ubicación.' : 'Enter a job title or employers for Map. Use up to ten words per title, including the location.';
    case 'RADAR_SOURCE': return es ? 'Elige una fuente y revisa sus enlaces. Usa páginas públicas de empleo sin claves ni credenciales.' : 'Choose a source and check its links. Use public career pages without keys or credentials.';
    case 'RADAR_BUSY': return es ? 'Ya hay una búsqueda o comprobación en curso. Puedes seguirla en Buscar ofertas.' : 'A search or check is running. You can follow it in Find jobs.';
    case 'RADAR_SLOW': return es ? 'El trabajo sigue en cola. Vuelve a abrir Buscar ofertas para recuperar el progreso.' : 'Your task is still queued. Reopen Find jobs to resume tracking.';
    case 'RADAR_LIMIT': return es ? `Puedes comprobar de 1 a ${MAX_CHECK} enlaces, añadir hasta ${MAX_SAVE} ofertas y guardar hasta 30 búsquedas.` : `Check 1 to ${MAX_CHECK} links, add up to ${MAX_SAVE} jobs and save up to 30 searches.`;
    case 'RADAR_CONFLICT': case 'RADAR_NOT_FOUND': return es ? 'La selección ha cambiado. Actualiza la página y vuelve a elegir.' : 'Your selection changed. Refresh the page and select again.';
    case 'RATE_LIMITED': return es ? 'Has hecho varias peticiones seguidas. Espera unos minutos y vuelve a intentarlo.' : 'Too many requests. Wait a few minutes and try again.';
    case 'UNAUTHORIZED': return es ? 'Vuelve a iniciar sesión para recuperar tus búsquedas.' : 'Sign in again to recover your searches.';
    default: return es ? 'No se pudo completar la operación. Vuelve a intentarlo o recupera el progreso en el historial.' : 'Could not complete the task. Please retry or resume progress from your history.';
  }
}

export function jobLabel(job: RadarJobView, es: boolean) {
  const criteria = job.criteria;
  if (!criteria) return es ? 'Enlaces importados' : 'Imported links';
  return [criteria.role, criteria.employers, criteria.location, criteria.country].filter(Boolean).join(' · ') || (es ? 'Todos los puestos' : 'All jobs');
}

export function progressLabel(progress: RadarProgress, es: boolean) {
  if (progress.stage === 'queued') return es ? 'En cola' : 'Queued';
  if (progress.stage === 'searching') return es ? 'Consultando fuentes' : 'Searching sources';
  if (progress.stage === 'checking') return es ? 'Comprobando enlaces' : 'Checking links';
  return es ? 'Completado' : 'Completed';
}

export function checkSummary(progress: RadarProgress, es: boolean) {
  return es ? `Abiertas ${progress.active ?? 0} · Cerradas ${progress.expired ?? 0} · Sin confirmar ${progress.unknown ?? 0}`
    : `Open ${progress.active ?? 0} · Closed ${progress.expired ?? 0} · Unconfirmed ${progress.unknown ?? 0}`;
}

export function displayDate(value: string | Date, es: boolean, onlyDay = false) {
  const date = new Date(value);
  return new Intl.DateTimeFormat(es ? 'es-ES' : 'en-GB', onlyDay
    ? { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }
    : { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(date);
}

export const field = 'w-full min-w-0 min-h-11 rounded-lg border border-control bg-surface px-3 py-2 text-base sm:text-sm font-normal text-text placeholder:text-text-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2';
export const label = 'flex min-w-0 flex-col gap-1.5 text-sm font-semibold text-text';
export const checkBox = 'h-5 w-5 shrink-0 rounded accent-action focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus';
