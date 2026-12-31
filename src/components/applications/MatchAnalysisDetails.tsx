'use client';

import { useState } from 'react';
import { useLanguage } from '@/lib/i18n/LanguageContext';
import { MATCH_DIMENSION_KEYS, MATCH_DIMENSION_LABELS, MATCH_WEIGHTS,
  type MatchEvidenceSnapshot, type MatchDetails, type MatchRequirement } from '@/lib/matching/types';
import RequirementEvidence from './RequirementEvidence';

const statusText = {
  es: { met: 'Acreditado', partial: 'Parcial', missing: 'Sin acreditar', unknown: 'Sin determinar' },
  en: { met: 'Supported', partial: 'Partial', missing: 'No evidence', unknown: 'Unclear' },
};
const dimensions = {
  es: MATCH_DIMENSION_LABELS,
  en: { tech_stack: 'Skills', experience_fit: 'Experience', work_mode: 'Workplace', salary_fit: 'Pay', career_alignment: 'Career goals' },
};

function Years({ requirement: r, es }: { requirement: MatchRequirement; es: boolean }) {
  if (typeof r.requiredYears !== 'number') return null;
  const years = typeof r.candidateYears === 'number' ? (r.candidateYearsIsUpperBound ? (es ? 'hasta ' : 'up to ') : '') + r.candidateYears : null;
  return <p className="text-sm text-text-muted">
    {es ? `La oferta pide ${r.requiredYears} años` : `The posting asks for ${r.requiredYears} years`}
    {r.experienceScope && ` · ${r.experienceScope}`}
    {years && (es ? `. Tus fuentes acreditan ${years} años` : `. Your sources show ${years} years`)}
    {years && r.candidateExperienceScope && ` · ${r.candidateExperienceScope}`}
  </p>;
}

export default function MatchAnalysisDetails({ evidence, details, offerId }: {
  offerId?: string; evidence: MatchEvidenceSnapshot | null; details: MatchDetails | null;
}) {
  const { language } = useLanguage();
  const es = language === 'es';
  const [unresolved, setUnresolved] = useState(false);
  if (!evidence) return <p className="text-sm text-text-muted">{es ? 'Actualiza el análisis con tu perfil y las reglas actuales.' : 'Refresh the analysis with your current profile and preferences.'}</p>;
  const required = evidence.requirements.filter(item => item.importance === 'required');
  const met = required.filter(item => item.status === 'met').length;
  const needsReview = required.length - met;
  const limits = new Set(evidence.adjustments.flatMap(item => item.requirementIds));
  const names = dimensions[language];
  return <section className="min-w-0 space-y-6 text-sm text-text [overflow-wrap:anywhere]" aria-label={es ? 'Desglose del encaje' : 'Match breakdown'}>
    <div className="space-y-2">
      <h2 className="font-display text-lg font-bold">{es ? 'Encaje con tu perfil' : 'Match with your profile'} · {evidence.score} %</h2>
      {details?.summary && <p className="leading-relaxed">{details.summary}</p>}
      {!!required.length && <p className="font-semibold">{es ? `${met} de ${required.length} requisitos obligatorios acreditados` :
        `${met} of ${required.length} required qualifications supported`}</p>}
      <p className="text-xs leading-5 text-text-muted">{es ?
        `La puntuación inicial es de ${evidence.baseScore}/100. Los pesos indican cuánto aporta cada dimensión antes de aplicar los límites.` :
        `The initial score is ${evidence.baseScore}/100. Weights show how much each dimension contributes before caps are applied.`}</p>
    </div>
    <dl className="divide-y divide-subtle rounded-xl border border-subtle px-4">
      {MATCH_DIMENSION_KEYS.map(key => {
        const value = evidence.scoreBreakdown?.[key], base = evidence.baseBreakdown?.[key];
        const explanation = details?.dimensions.find(dim => dim.key === key)?.explanation;
        return <div key={key} className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-1 py-3">
          <dt className="font-semibold">{names[key]}
            <span className="ml-2 inline-block text-xs font-normal text-text-muted">{es ? 'Peso' : 'Weight'} {Math.round(100 * MATCH_WEIGHTS[key])} %</span>
          </dt>
          <dd className="text-right font-medium tabular-nums">
            {Number.isFinite(base) && base !== value && <span className="mr-2 text-xs text-text-muted">{es ? 'Inicial' : 'Initial'} {base}</span>}
            {Number.isFinite(value) ? `${value}/100` : '—'}
          </dd>
          {explanation && <dd className="col-span-2 leading-6 text-text-muted">{explanation}</dd>}
        </div>;
      })}
    </dl>
    {evidence.adjustments.length > 0 && <section className="space-y-2" aria-label={es ? 'Ajustes aplicados' : 'Applied adjustments'}>
      <h3 className="font-semibold">{es ? 'Ajustes aplicados' : 'Applied adjustments'}</h3>
      <ul className="space-y-2">{evidence.adjustments.map((adjustment, index) => <li key={index} className="rounded-lg border border-control p-3">
        <p>{adjustment.reason}</p>
        <p className="mt-1 text-xs text-text-muted">{es ? 'Límite global' : 'Overall cap'} {adjustment.overallCap}/100
          {adjustment.dimension && ` · ${names[adjustment.dimension]} ${adjustment.dimensionCap}/100`}</p>
      </li>)}</ul>
    </section>}
    <section className="space-y-3" aria-label={es ? 'Requisitos y evidencias' : 'Requirements and evidence'}>
      <h3 className="font-semibold">{es ? 'Requisitos y evidencias' : 'Requirements and evidence'}</h3>
      <p className="text-xs leading-5 text-text-muted">{es ? '«Sin acreditar» indica que faltan ejemplos en las fuentes revisadas. Puedes aportar tu experiencia real en cada requisito.' :
        '“No evidence” means we found no examples in the sources reviewed. You can add your experience for each requirement.'}</p>
      {needsReview > 0 && <label className="flex min-h-11 cursor-pointer items-center gap-2 font-medium">
        <input type="checkbox" className="h-5 w-5 shrink-0 accent-action" checked={unresolved} onChange={event => setUnresolved(event.target.checked)} />
        {es ? `Solo obligatorios pendientes (${needsReview})` : `Only unresolved requirements (${needsReview})`}
      </label>}
      {evidence.requirements.map(req => <article key={req.id} hidden={unresolved && needsReview > 0 && (req.status === 'met' || req.importance !== 'required')}
        className="space-y-3 rounded-xl border border-subtle p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="font-semibold">{req.name}</h4>
          <span className="rounded-md border border-control px-2 py-1 text-xs font-medium">{statusText[language][req.status]}</span>
        </div>
        <p className="text-xs leading-5 text-text-muted">{[
          req.importance === 'required' ? (es ? 'Obligatorio' : 'Required') : (es ? 'Deseable' : 'Preferred'),
          req.core && (es ? 'Competencia central' : 'Core skill'),
          limits.has(req.id) && (es ? 'Afecta al límite de puntuación' : 'Affects the score cap'),
          req.alternatives.length > 0 && (es ? 'Alternativas ' : 'Alternatives ') + req.alternatives.join(', '),
        ].filter(Boolean).join(' · ')}</p>
        <Years requirement={req} es={es} />
        {details && <p>{details.requirements.find(item => item.requirementId === req.id)?.explanation}</p>}
        <blockquote className="border-l-2 border-control pl-3 text-text-muted"><span className="font-medium">{es ? 'Oferta' : 'Posting'} · </span>{req.offerEvidence.quote}</blockquote>
        {req.candidateEvidence.map((proof, index) => <blockquote key={index} className="border-l-2 border-control pl-3 text-text-muted">
          <span className="font-medium">{proof.sourceId === 'cv' ? (es ? 'CV' : 'Resume') : (es ? 'Perfil' : 'Profile')} · </span>{proof.quote}</blockquote>)}
        {offerId && req.status !== 'met' && <RequirementEvidence offerId={offerId} requirementId={req.id} inputHash={evidence.inputHash} />}
      </article>)}
    </section>
    {details && details.nextSteps.length > 0 && <section className="space-y-2">
      <h3 className="font-semibold">{es ? 'Próximos pasos' : 'Next steps'}</h3>
      <ul className="list-disc space-y-2 pl-5">{details.nextSteps.map((step, index) => <li key={index}>{step}</li>)}</ul>
    </section>}
  </section>;
}
