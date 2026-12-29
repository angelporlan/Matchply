'use client';

import Link from 'next/link';
import { useRef, useState } from 'react';
import { ArrowRight, ClipboardCheck, Link2, LockKeyhole, Mail } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { trackUmamiConversion } from '@/components/analytics/UmamiTracker';
import { COMPARISON_PATHS, type Channel } from '@/lib/acquisition';
import mail from '@/lib/acquisition-mail.json';
import type { Language } from '@/lib/i18n/types';
import { compareJobs, MAX_JOB_TEXT, MAX_TERMS, type ComparisonIssue, type Mention } from '@/lib/job-comparison';
import { passComparison } from '@/lib/job-comparison-draft';

const examples = {
  es: {
    a: 'Soporte de producto. Atenderás incidencias en Zendesk, reproducirás errores y explicarás la resolución al cliente. Se valora el manejo de SQL.',
    b: 'QA de aplicaciones. Investigarás incidencias en distintos navegadores y documentarás pruebas de regresión. Buscamos experiencia con Playwright. Se valora SQL.',
    terms: 'Zendesk, incidencias, SQL, regresión, Playwright',
  },
  en: {
    a: 'Product support. Handle tickets in Zendesk, reproduce bugs and explain the fix to the customer. SQL is a plus.',
    b: 'Application QA. Investigate tickets across browsers and document regression tests. Experience with Playwright is required. SQL is a plus.',
    terms: 'Zendesk, tickets, SQL, regression, Playwright',
  },
};

const field = 'w-full rounded-lg border border-control bg-canvas px-3.5 py-3 text-base leading-6 text-text placeholder:text-text-muted focus:outline-none focus:ring-2 focus:ring-focus aria-[invalid=true]:border-danger-text';
const link = 'inline-flex min-h-11 items-center gap-2 rounded-lg text-sm font-semibold text-ai-action underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus';
type Result = { demo: boolean; custom: boolean; mentions: Mention[] };
type Props = { language: Language; channel: Channel; startsTrial: boolean };

export default function JobComparison({ language, channel, startsTrial }: Props) {
  const es = language === 'es';
  const [values, setValues] = useState({ a: '', b: '', terms: '' });
  const [result, setResult] = useState<Result | null>(null);
  const [issue, setIssue] = useState<ComparisonIssue | null>(null);
  const resultTitle = useRef<HTMLHeadingElement>(null);
  const [shareHint, setShareHint] = useState('');
  const [revision, setRevision] = useState(0);
  const invite = mail[language];
  const mailto = `mailto:${mail.to}?subject=${encodeURIComponent(invite.subject)}&body=${encodeURIComponent(invite.body)}`;
  const job = es ? 'Oferta' : 'Job';
  const error = issue === 'terms'
    ? es ? `Usa hasta ${MAX_TERMS} términos de 45 caracteres como máximo, sin enlaces ni correos.` : `Enter up to ${MAX_TERMS} terms of at most 45 characters, without links or email addresses.`
    : issue === 'duplicate'
      ? es ? 'Los dos textos son iguales. Pega otra oferta para comparar.' : 'The two descriptions are identical. Paste a different job to compare.'
      : es ? `Pega la descripción de la oferta ${issue?.toUpperCase()} con al menos 80 caracteres y seis palabras.` : `Paste the description for job ${issue?.toUpperCase()} with at least 80 characters and six words.`;

  function update(key: keyof typeof values, value: string) {
    setIssue(null);
    setResult(null);
    setValues(previous => ({ ...previous, [key]: value }));
  }
  function compare(demo: boolean) {
    const source = demo ? examples[language] : values;
    const comparison = compareJobs(source.a, source.b, source.terms);
    if ('error' in comparison) {
      setResult(null);
      setIssue(comparison.error);
      document.getElementById('job-' + (comparison.error === 'duplicate' ? 'b' : comparison.error))?.focus();
      return;
    }
    setIssue(null);
    setRevision(previous => previous + 1);
    setResult({ ...comparison, demo });
    trackUmamiConversion(demo ? 'comparison_demo' : 'comparison_completed');
    requestAnimationFrame(() => resultTitle.current?.focus());
  }
  async function share() {
    try {
      await navigator.clipboard.writeText(location.origin + COMPARISON_PATHS[language] + '?via=referral');
      trackUmamiConversion('referral_copied');
      setShareHint(es ? 'Enlace copiado sin tus textos.' : 'Link copied without your text.');
    } catch { setShareHint(es ? 'Copia la dirección pública de esta página.' : 'Copy the public address of this page.'); }
  }
  return <>
    <form className="mt-8 space-y-5 rounded-2xl border border-subtle bg-surface p-4 shadow-xs sm:p-6" autoComplete="off"
      onSubmit={event => { event.preventDefault(); compare(false); }} noValidate>
      <div className="grid gap-5 md:grid-cols-2">
        {(['a', 'b'] as const).map(key => {
          const invalid = issue === key || (issue === 'duplicate' && key === 'b');
          return <div key={key} className="min-w-0">
            <label htmlFor={'job-' + key} className="mb-2 block font-display text-lg font-semibold">{job} {key.toUpperCase()}</label>
            <textarea id={'job-' + key} rows={6} value={values[key]} maxLength={MAX_JOB_TEXT} className={field}
              aria-invalid={invalid} aria-describedby={invalid ? 'comparison-error' : 'job-help'} spellCheck={false}
              required placeholder={es ? 'Pega el puesto, las tareas y los requisitos…' : 'Paste the role, responsibilities and requirements…'}
              onChange={event => update(key, event.target.value)} />
            <p className="text-right text-xs tabular-nums text-text-muted">{values[key].length.toLocaleString(language)} / {MAX_JOB_TEXT.toLocaleString(language)}</p>
          </div>;
        })}
      </div>
      <div>
        <label htmlFor="job-terms" className="mb-2 block text-sm font-semibold">{es ? 'Términos que quieres comparar (opcional)' : 'Terms to compare (optional)'}</label>
        <input id="job-terms" type="text" className={field} maxLength={500} spellCheck={false} aria-invalid={issue === 'terms'}
          aria-describedby={issue === 'terms' ? 'comparison-error' : 'term-help'} placeholder={es ? 'SQL, gestión de incidencias, inglés' : 'SQL, incident management, English'}
          value={values.terms} onChange={event => update('terms', event.target.value)} />
        <p id="term-help" className="mt-2 text-sm leading-5 text-text-muted">{es
          ? 'Separa hasta 12 expresiones con comas. Si lo dejas vacío, buscaremos términos habituales de soporte, datos y tecnología.'
          : 'Separate up to 12 phrases with commas. Leave blank to look for common support, data and technology terms.'}</p>
      </div>
      {issue && <p role="alert" id="comparison-error" className="text-sm font-semibold text-danger-text">{error}</p>}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <Button type="submit">{es ? 'Comparar requisitos' : 'Compare requirements'}<ArrowRight size={17} aria-hidden /></Button>
        <Button type="button" variant="secondary" onClick={() => compare(true)}>{es ? 'Ver un ejemplo' : 'See an example'}</Button>
      </div>
      <p className="flex gap-2 text-sm leading-5 text-text-muted" id="job-help"><LockKeyhole className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
        {es ? 'La comparación se hace en tu navegador, sin CV ni registro. Evita pegar datos personales.' : 'The comparison runs in your browser. No resume or account needed. Leave out personal information.'}</p>
    </form>
    {result && <section key={revision} aria-labelledby="job-result" className="mt-9">
      <h2 id="job-result" ref={resultTitle} tabIndex={-1} className="scroll-mt-6 rounded font-display text-2xl font-semibold focus:outline-none">
        {result.demo ? es ? 'Ejemplo de soporte y QA' : 'Support and QA example' : es ? 'En qué se parecen y en qué cambian' : 'What the jobs share and where they differ'}</h2>
      {result.demo && <div className="mt-4 grid gap-4 text-sm leading-6 text-text-muted md:grid-cols-2">
        {(['a', 'b'] as const).map(key => <p key={key}><strong className="text-text">{job} {key.toUpperCase()} · </strong>{examples[language][key]}</p>)}
      </div>}
      <Evidence result={result} es={es} />
      {result.demo
        ? <Button type="button" variant="secondary" onClick={() => { setResult(null); document.getElementById('job-a')?.focus(); }}>
          {es ? 'Comparar mis ofertas' : 'Compare my jobs'}</Button>
        : <Selection language={language} channel={channel} startsTrial={startsTrial} values={values} />}
    </section>}
    <div className="mt-6 flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
      <div>
        <a className={link} href={mailto} onClick={() => trackUmamiConversion('guide_mail_opened')}>
          <Mail size={16} aria-hidden />{es ? 'Pedir la guía por correo' : 'Request the guide by email'}</a>
        <p className="max-w-xl text-xs leading-5 text-text-muted">{es
          ? 'Se abrirá tu correo sin las ofertas. Si envías la solicitud, recibirás una sola respuesta con el ejercicio y el enlace a Matchply.'
          : 'Your email app will open without the job descriptions. Send the request to get one reply with the exercise and a Matchply link.'}</p>
      </div>
      <div>
        <button type="button" className={link} onClick={share}><Link2 size={16} aria-hidden />{es ? 'Copiar enlace al comparador' : 'Copy link to comparison tool'}</button>
        <p className="text-xs text-text-muted" role="status">{shareHint}</p>
      </div>
    </div>
  </>;
}

function Evidence({ result, es }: { result: Result; es: boolean }) {
  const [proof, setProof] = useState<string[]>([]);
  const groups = [
    { label: es ? 'En ambas' : 'Both jobs', items: result.mentions.filter(m => m.a && m.b) },
    { label: es ? 'Solo en A' : 'Only in A', items: result.mentions.filter(m => m.a && !m.b) },
    { label: es ? 'Solo en B' : 'Only in B', items: result.mentions.filter(m => m.b && !m.a) },
  ];
  const absent = result.mentions.filter(item => !item.a && !item.b);
  const supported = result.mentions.filter(item => proof.includes(item.term));
  return <div className="my-5 space-y-4">
    {groups.some(group => group.items.length > 0) ? <>
      <p className="text-sm leading-6 text-text-muted">{es
        ? 'Abre las frases originales. Marca solo los términos para los que tengas un ejemplo concreto.'
        : 'Read the original sentences. Check only terms you can support with a concrete example.'}</p>
      <div className="grid gap-4 md:grid-cols-3">
        {groups.map(group => <section key={group.label} className="min-w-0 rounded-xl border border-subtle bg-surface p-4">
          <h3 className="mb-2 font-display text-lg font-semibold">{group.label}</h3>
          {!group.items.length && <p className="text-sm text-text-muted">{es ? 'Sin coincidencias' : 'No matches'}</p>}
          <ul className="divide-y divide-subtle">
            {group.items.map(item => <li key={item.term} className="py-1 [overflow-wrap:anywhere]">
              <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-medium">
                <input type="checkbox" className="h-5 w-5 shrink-0 accent-ai-action" checked={proof.includes(item.term)}
                  onChange={event => setProof(event.target.checked ? [...proof, item.term] : proof.filter(term => term !== item.term))} />
                {item.term}
              </label>
              <details className="text-sm">
                <summary className="min-h-11 cursor-pointer rounded py-3 text-text-muted underline underline-offset-4 focus-visible:ring-2 focus-visible:ring-focus">
                  {es ? 'Ver contexto' : 'Read context'}<span className="sr-only"> · {item.term}</span>
                </summary>
                {(['a', 'b'] as const).map(key => item[key] && <p key={key} className="mb-3 leading-6 text-text-muted"><strong>{key.toUpperCase()} · </strong>{item[key]}</p>)}
              </details>
            </li>)}
          </ul>
        </section>)}
      </div>
      <p className="flex items-start gap-2 rounded-lg bg-success-surface p-4 text-sm leading-6 text-success-text" role="status">
        <ClipboardCheck className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
        <span><strong>{es ? 'Términos que puedes demostrar' : 'Terms you can back up'} · A {supported.filter(m => m.a).length} · B {supported.filter(m => m.b).length}</strong>
          <span className="block">{es ? 'Da prioridad a los requisitos imprescindibles, aunque sean menos.' : 'Give more weight to essential requirements, even if there are fewer of them.'}</span>
        </span>
      </p>
    </> : <p className="rounded-lg border border-subtle bg-surface p-4 text-sm leading-6">
      {es ? 'No encontramos menciones literales. Prueba a escribir una tarea concreta tal como aparece en la oferta.' : 'No exact mentions found. Try adding a specific task using the wording of the job description.'}</p>}
    {result.custom && absent.length > 0 && <p className="text-sm leading-6 text-text-muted [overflow-wrap:anywhere]">
      {es ? 'Sin mención literal en los dos textos' : 'Not mentioned verbatim in either posting'} · {absent.map(m => m.term).join(', ')}</p>}
  </div>;
}

function Selection({ language, channel, startsTrial, values }: Props & { values: { a: string; b: string } }) {
  const es = language === 'es';
  const [selected, setSelected] = useState<'a' | 'b' | null>(null);
  const [keepNext, setKeepNext] = useState(false);
  const [failed, setFailed] = useState(false);
  const [leaving, setLeaving] = useState(false);
  function proceed() {
    if (!selected || leaving) return;
    if (!passComparison({ selected: values[selected], other: keepNext ? values[selected === 'a' ? 'b' : 'a'] : undefined })) {
      setFailed(true);
      return;
    }
    setLeaving(true);
    trackUmamiConversion('comparison_selected');
    // A real navigation runs the guest gate and reads the new locale. No prefetch or URL payload.
    window.location.assign(`/try?via=${channel}&capture=compare-${language}`);
  }
  return <section className="rounded-xl border border-subtle bg-surface p-5 sm:p-6">
    <fieldset>
      <legend className="font-display text-xl font-semibold">{es ? '¿Por cuál quieres empezar?' : 'Which one will you start with?'}</legend>
      <div className="mt-3 flex flex-wrap gap-3">
        {(['a', 'b'] as const).map(key => <label key={key} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-control px-4 font-medium">
          <input type="radio" name="chosen-job" value={key} checked={selected === key} className="h-5 w-5 accent-ai-action"
            onChange={() => { setSelected(key); setFailed(false); }} />
          {es ? 'Oferta' : 'Job'} {key.toUpperCase()}
        </label>)}
      </div>
    </fieldset>
    <p className="mt-4 text-sm leading-6 text-text-muted">{startsTrial
      ? es ? 'Revisa la oferta elegida, añade tu CV y descarga un PDF gratis sin cuenta ni tarjeta.' : 'Review your selected job, add your resume and download one PDF for free without an account or card.'
      : es ? 'Podrás revisar y editar la oferta antes de guardarla en Matchply.' : 'You can review and edit the job before saving it in Matchply.'}</p>
    {startsTrial && <label className="mt-2 flex min-h-11 cursor-pointer items-center gap-3 text-sm leading-6">
      <input type="checkbox" checked={keepNext} onChange={event => setKeepNext(event.target.checked)} className="h-5 w-5 shrink-0 accent-ai-action" />
      {es ? 'Conservar también la segunda oferta en esta pestaña para revisarla tras adaptar mi CV.' : 'Keep the second job in this tab for review after I tailor my resume.'}
    </label>}
    <Button className="mt-4" type="button" disabled={!selected} loading={leaving} onClick={proceed}>
      {startsTrial ? es ? 'Preparar mi CV' : 'Prepare my resume' : es ? 'Revisar la oferta' : 'Review the job'}<ArrowRight size={17} aria-hidden />
    </Button>
    {failed && <p className="mt-4 text-sm text-danger-text" role="alert">{es
      ? 'El navegador ha bloqueado el almacenamiento de esta pestaña. Copia el texto de la oferta y pégalo al continuar.'
      : 'Your browser blocked tab storage. Copy the job description and paste it in the next step.'}{' '}
      <a className="font-medium underline" href={`/try?via=${channel}`}>{es ? 'Continuar sin transferir' : 'Continue without transferring'}</a></p>}
    <p className="mt-4 text-sm leading-6 text-text-muted">{es
      ? 'Si gestionas varias candidaturas, Pro permite comparar ofertas en lote y conservar más versiones del CV.'
      : 'For multiple applications, Pro lets you compare jobs in batches and keep more resume versions.'}{' '}
      <Link href="/#pricing" className="font-semibold underline underline-offset-4">{es ? 'Ver planes y precios' : 'View plans and pricing'}</Link></p>
  </section>;
}
