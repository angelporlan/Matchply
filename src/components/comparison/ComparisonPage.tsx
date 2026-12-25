import type { Metadata } from 'next';
import BlogShell from '@/components/blog/BlogShell';
import { COMPARISON_PATHS, readChannel } from '@/lib/acquisition';
import { publicOrigin } from '@/lib/blog-metadata';
import type { Language } from '@/lib/i18n/types';
import { getTryGate } from '@/lib/try-gate';
import JobComparison from './JobComparison';

export function comparisonMetadata(language: Language): Metadata {
  const es = language === 'es';
  const title = es ? 'Comparar los requisitos de dos ofertas de empleo | Matchply' : 'Compare two job descriptions | Matchply';
  const description = es
    ? 'Compara dos vacantes gratis, identifica qué requisitos comparten y decide qué experiencia destacar en tu CV. Sin registro y con ejemplos de soporte y QA.'
    : 'Compare two job postings for free. Find shared requirements and decide which experience to highlight on your resume. No account needed.';
  const path = COMPARISON_PATHS[language];
  return {
    metadataBase: new URL(publicOrigin()), title, description,
    alternates: { canonical: path, languages: { ...COMPARISON_PATHS, 'x-default': COMPARISON_PATHS.es } },
    openGraph: { title, description, url: path, siteName: 'Matchply', type: 'website', locale: es ? 'es_ES' : 'en_GB' },
    robots: { index: true, follow: true },
  };
}

export async function ComparisonPage({ language, via }: { language: Language; via?: string | string[] }) {
  const es = language === 'es';
  const channel = readChannel(via);
  const alternate = COMPARISON_PATHS[es ? 'en' : 'es'] + (channel ? `?via=${channel}` : '');
  const gate = await getTryGate();
  const startsTrial = gate.kind === 'entry' || gate.href !== '/dashboard';
  return <BlogShell language={language} alternate={alternate}>
    <div lang={language} className="mx-auto max-w-5xl">
      <div className="max-w-3xl">
        <p className="mb-3 text-sm font-semibold text-ai-action">{es ? 'Comparador de vacantes' : 'Job description comparison'}</p>
        <h1 className="font-display text-3xl font-bold tracking-tight text-text sm:text-5xl">
          {es ? '¿A qué oferta me presento primero?' : 'Which job should I apply for first?'}
        </h1>
        <p className="mt-4 max-w-2xl text-base leading-7 text-text-muted sm:text-lg">
          {es ? 'Compara los requisitos de dos ofertas. Marca los que puedas demostrar con un ejemplo y elige qué destacar en tu CV.'
            : 'Compare two job descriptions. Mark the requirements you can back up with examples and choose what to highlight on your resume.'}
        </p>
      </div>
      <JobComparison language={language} channel={channel ?? 'compare'} startsTrial={startsTrial} />
      <section className="mt-12 grid gap-6 border-t border-subtle pt-8 text-sm leading-6 text-text-muted sm:grid-cols-2">
        <div>
          <h2 className="font-display text-lg font-semibold text-text">{es ? 'Cómo interpretar las coincidencias' : 'How to read the comparison'}</h2>
          <p className="mt-2">{es ? 'Se buscan palabras y expresiones completas. Una mención puede ser opcional o estar negada. Revisa cada frase y comprueba el horario, la ubicación y cualquier requisito imprescindible.'
            : 'This tool finds whole words and phrases. A mention may be optional or negated. Read each sentence and check location, working hours and any deal breakers.'}</p>
        </div>
        <div>
          <h2 className="font-display text-lg font-semibold text-text">{es ? '¿Qué cambia en mi CV?' : 'What should I change on my resume?'}</h2>
          <p className="mt-2">{es ? 'Para soporte puedes explicar cómo resolviste una incidencia con el cliente. Para QA, cómo reprodujiste el error y verificaste la corrección. Usa solo hechos que puedas defender en una entrevista.'
            : 'For support, explain how you resolved an issue with a customer. For QA, explain how you reproduced the bug and verified the fix. Stick to facts you can discuss in an interview.'}</p>
        </div>
      </section>
    </div>
  </BlogShell>;
}
