'use client';

import { useState } from 'react';
import { CheckCircle2, Copy, ListChecks, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import StoryBank from './StoryBank';
import {
  ANSWER_LIMIT, emptyStory, PRACTICE_LIMIT, QUESTION_LIMIT, STORY_FIELDS,
  type PracticePrompt, type Story, type StoryField,
} from '@/lib/application-prep';

const labels: Record<StoryField, [string, string, string, string]> = {
  situation: ['Situación', 'Situation', '¿Qué estaba pasando?', 'What was happening?'],
  task: ['Tarea', 'Task', '¿Qué dependía de ti?', 'What were you responsible for?'],
  action: ['Tu acción', 'Your action', '¿Qué hiciste y por qué?', 'What did you do and why?'],
  result: ['Resultado', 'Result', '¿Qué cambió y cómo lo comprobaste?', 'What changed and how did you check it?'],
  reflection: ['Reflexión', 'Reflection', '¿Qué aprendiste y cómo lo aplicarías aquí?', 'What did you learn and how would you apply it here?'],
};
const control = 'mt-1 block min-h-11 w-full min-w-0 rounded-lg border border-control bg-canvas px-3 py-2 text-base font-normal text-text focus-visible:ring-2 focus-visible:ring-focus sm:text-sm';
const icon = 'h-4 w-4 shrink-0 stroke-[1.75]';
const key = (question: string) => question.toLowerCase().trim().replace(/\s+/g, ' ');

type Props = {
  es: boolean; offerId: string; prompts: PracticePrompt[]; stories: Story[]; onChange: (stories: Story[]) => void;
  onCopy: (text: string) => void;
};

export default function InterviewPractice({ es, offerId, prompts, stories, onChange, onCopy }: Props) {
  const [selected, setSelected] = useState(stories[0]?.question ?? prompts[0].question);
  const [custom, setCustom] = useState('');
  const [rehearse, setRehearse] = useState(false);
  const options = new Map(prompts.map(prompt => [key(prompt.question), prompt]));
  for (const story of stories) {
    if (!options.has(key(story.question))) options.set(key(story.question), { question: story.question, tip: '' });
  }
  const current = options.get(key(selected)) ?? prompts[0];
  const index = stories.findIndex(item => key(item.question) === key(current.question));
  const answer = stories[index] ?? emptyStory(current.question);
  const full = stories.length >= PRACTICE_LIMIT && index < 0;
  const completed = STORY_FIELDS.filter(field => answer[field].trim());
  const script = completed.map(field => answer[field].trim()).join('\n\n');
  const replaceAnswer = (next: Story) => {
    onChange(index < 0 ? [...stories, next] : stories.map((item, i) => i === index ? next : item));
  };
  const remove = () => {
    if (!window.confirm(es ? '¿Quitar esta respuesta al guardar?' : 'Remove this answer when you save?')) return;
    onChange(stories.filter((_, i) => i !== index));
    setSelected(prompts[0].question);
    setRehearse(false);
  };
  const add = () => {
    const question = custom.trim();
    if (!question) return;
    if (!options.has(key(question))) onChange([...stories, emptyStory(question)]);
    setSelected(question);
    setCustom('');
    setRehearse(false);
  };
  return <section className="min-w-0 space-y-4 border-t border-subtle pt-5">
    <div>
      <h3 className="flex items-center gap-2 font-display text-xl font-bold">
        <ListChecks className="h-5 w-5 shrink-0 stroke-[1.75]" aria-hidden />{es ? 'Practicar la entrevista' : 'Practice the interview'}
      </h3>
      <p className="mt-1 max-w-prose text-sm leading-6 text-text-muted">
        {es ? 'Prepara hasta 12 respuestas con el método STAR y añade una reflexión. Estas notas son privadas y quedan fuera de la carta y el CV.'
          : 'Prepare up to 12 STAR answers and add a reflection. Your private notes stay out of the letter and resume.'}
      </p>
    </div>
    <label className="block min-w-0 text-sm font-semibold">
      {es ? 'Elige una pregunta' : 'Choose a question'}
      <select className={control} value={key(current.question)} onChange={event => {
        setSelected(event.target.value); setRehearse(false);
      }}>
        {Array.from(options, ([value, item]) => <option key={value} value={value}>
          {stories.some(s => key(s.question) === value) && (es ? 'Con notas · ' : 'With notes · ')}{item.question}
        </option>)}
      </select>
    </label>
    <details>
      <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold underline underline-offset-4">
        {es ? 'Añadir mi propia pregunta' : 'Add my own question'}
      </summary>
      <label className="block text-sm font-semibold">
        {es ? 'Tu pregunta' : 'Your question'}
        <textarea rows={2} className={control} maxLength={QUESTION_LIMIT} value={custom} onChange={event => setCustom(event.target.value)} />
      </label>
      <Button type="button" className="mt-2" size="sm" variant="secondary" disabled={!custom.trim() || stories.length >= PRACTICE_LIMIT} onClick={add}>
        {es ? 'Añadir pregunta' : 'Add question'}
      </Button>
    </details>
    <div className="space-y-2 rounded-xl bg-surface-muted p-4 text-sm leading-6 [overflow-wrap:anywhere]">
      <h4 className="text-base font-semibold">{current.question}</h4>
      {current.tip && <p className="text-text-muted">{current.tip}</p>}
      {current.quote && <p><strong>{es ? 'En la oferta' : 'In the posting'}</strong> · {current.quote}</p>}
      {current.evidence && <p><strong>{es ? 'En tu experiencia' : 'In your experience'}</strong> · {current.evidence}</p>}
    </div>
    {full ? <p role="status" className="text-sm text-warning-text">{es ? 'Ya tienes 12 respuestas. Quita una para añadir otra.' : 'You have 12 answers. Remove one to add another.'}</p> : <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex items-center gap-2 text-sm font-medium">
          {completed.length === 5 && <CheckCircle2 className={icon + ' text-success-text'} aria-hidden />}
          {completed.length} / 5 {es ? 'apartados' : 'sections'}
        </span>
        <Button type="button" variant="secondary" size="sm" disabled={!script} aria-pressed={rehearse} onClick={() => setRehearse(!rehearse)}>
          {rehearse ? (es ? 'Seguir editando' : 'Keep editing') : (es ? 'Ensayar respuesta' : 'Rehearse answer')}
        </Button>
      </div>
      {!rehearse && <StoryBank key={key(current.question)} offerId={offerId} es={es} hasText={!!script} onChoose={story => {
        replaceAnswer({ ...story, question: current.question });
      }} />}
      {rehearse ? <p className="max-w-prose whitespace-pre-wrap text-base leading-7 [overflow-wrap:anywhere]">{script}</p> :
        <div className="grid min-w-0 gap-4 xl:grid-cols-2">
          {STORY_FIELDS.map(field => <label key={field} className={'min-w-0 text-sm font-semibold' + (field === 'action' ? ' xl:col-span-2' : '')}>
            {labels[field][es ? 0 : 1]}
            <textarea maxLength={ANSWER_LIMIT} className={control} rows={3} value={answer[field]} placeholder={labels[field][es ? 2 : 3]}
              onChange={event => replaceAnswer({ ...answer, [field]: event.target.value })} />
          </label>)}
        </div>}
      {index >= 0 && <div className="flex flex-wrap gap-2">
        <Button type="button" variant="secondary" size="sm" disabled={!script} onClick={() => onCopy(script)}>
          <Copy aria-hidden className={icon} />{es ? 'Copiar respuesta' : 'Copy answer'}
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={remove} className="text-danger-text">
          <Trash2 aria-hidden className={icon} />{es ? 'Quitar respuesta' : 'Remove answer'}
        </Button>
      </div>}
    </>}
  </section>;
}
