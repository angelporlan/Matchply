'use client';

import { useDeferredValue, useMemo } from 'react';
import { ListChecks } from 'lucide-react';
import { useLanguage } from '@/lib/i18n/LanguageContext';
import { reviewCvFacts, type FactDifference } from '@/lib/cv-optimization/facts';
import type { CvAnalysis } from '@/lib/cv-optimization/types';

const copy: Record<FactDifference['kind'], [string, string]> = {
  identity: ['Nombre cambiado', 'Name changed'],
  contact: ['Datos de contacto distintos', 'Different contact details'],
  omission: ['Entrada original ausente o modificada', 'Original entry missing or changed'],
  entry: ['Puesto, título, empresa o fechas diferentes', 'Different role, qualification, company or dates'],
  metric: ['Cifra nueva', 'New figure'],
  moved: ['Cifra de otra experiencia', 'Figure from another role'],
  level: ['Nivel de idioma nuevo', 'New language level'],
  skill: ['Competencia nueva', 'New skill'],
};

export default function CvFactReview({ content, original, analysis }: { content: string; original: string; analysis: CvAnalysis | null }) {
  const es = useLanguage().language === 'es';
  const deferred = useDeferredValue(content);
  const items = useMemo(() => reviewCvFacts(deferred, original, analysis), [deferred, original, analysis]);
  return <details className="min-w-0 rounded-lg border border-subtle bg-canvas p-3" aria-busy={deferred !== content}>
    <summary className="min-h-11 cursor-pointer text-sm font-semibold text-text">
      <ListChecks className="mr-1 inline h-4 w-4 stroke-[1.75]" aria-hidden />
      {es ? 'Contrastar con el original' : 'Check against original'}
      <span className={'ml-1 inline-block rounded-full px-2 py-1 text-xs ' + (items.length ? 'bg-warning-surface text-warning-text' : 'bg-surface-muted text-text-muted')}>
        {items.length} {es ? 'por revisar' : 'to review'}
      </span>
    </summary>
    <p className="mt-1 text-xs leading-5 text-text-muted">
      {es ? 'Compara datos concretos con el CV de partida en tu navegador. Puede señalar datos reales que solo constan en tu perfil. Comprueba también el contexto de cada logro.'
        : 'Checks specific details against the source resume in your browser. Facts listed only in your profile may be flagged. Also review the context of each achievement.'}
    </p>
    {items.length ? <ul className="mt-3 max-h-80 divide-y divide-subtle overflow-y-auto text-sm">
      {items.slice(0, 60).map((item, index) => <li className="py-2 [overflow-wrap:anywhere]" key={index}>
        <p className="font-semibold">{copy[item.kind][es ? 0 : 1]}</p>
        {item.value && <p className="mt-1 text-text-muted">{item.value}</p>}
      </li>)}
      {items.length > 60 && <li className="py-2">{es ? 'Se muestran las primeras 60 diferencias.' : 'Showing the first 60 differences.'}</li>}
    </ul> : <p className="mt-2 text-sm">{es ? 'No se detectaron diferencias en los datos comprobados.' : 'No differences detected in the details checked.'}</p>}
  </details>;
}
