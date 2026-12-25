'use client';

import { useState } from 'react';
import { Copy } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { CHANNELS, CHANNEL_STAGES, COMPARISON_PATHS, channelEvent, trialLink, type Channel } from '@/lib/acquisition';

const drafts: Record<Channel, [string, string]> = {
  compare: ['Comparador', '¿Dudas entre dos ofertas de empleo? Compara lo que piden, marca los requisitos que puedas demostrar y elige por dónde empezar. He creado este comparador de Matchply para hacerlo sin subir el CV ni registrarte.'],
  capter: ['Email', 'Aquí tienes la prueba que me pediste. Elige una oferta que te interese, sube tu CV o pega el texto y revisa los cambios antes de descargar el PDF. Si te falla el enlace de la vacante, pega su descripción.'],
  linkedin: ['LinkedIn', 'Una incidencia puede servir para dos candidaturas. En soporte explicaría cómo resolví el problema al cliente. En QA contaría cómo reproduje el fallo y verifiqué la corrección. ¿Qué experiencia destacarías tú? He creado un comparador en Matchply para que elijas entre dos vacantes sin subir tu CV.'],
  community: ['Comunidades', 'Ejercicio para esta semana. Escoged dos ofertas y buscad tres requisitos en cada una. ¿Qué ejemplo real podéis dar de cada requisito? He creado el comparador de Matchply para hacer el ejercicio sin registro ni compartir el CV en el grupo.'],
  workshop: ['Talleres y escuelas', 'Propongo un taller de 30 minutos para vuestro alumnado. Con dos vacantes ficticias y una incidencia de soporte, practicaremos cómo describir una misma experiencia en un CV de soporte y otro de QA. Soy el creador de Matchply. La actividad puede hacerse en papel, sin registro. ¿Os interesa que os pase el guion?'],
  referral: ['Recomendaciones', 'Si estás eligiendo entre dos vacantes, aquí puedes comparar los requisitos antes de preparar tu CV. Funciona sin subir archivos ni crear una cuenta.'],
};
const stageLabels: Record<typeof CHANNEL_STAGES[number], string> = {
  comparison_demo: 'Ejemplo', comparison_completed: 'Textos propios', comparison_selected: 'Selección',
  guide_mail_opened: 'Abrir correo', trial_started: 'Prueba', cv_imported: 'CV importado',
  cv_optimized: 'Adaptación', cv_downloaded: 'PDF', repeat_offer_submitted: 'Otra oferta',
  signup_completed: 'Registro', checkout_opened: 'Ir a compra',
};

export default function AcquisitionChannels({ events }: { events: Array<{ x: string; y: number }> | null }) {
  const [channel, setChannel] = useState<Channel>('linkedin');
  const [message, setMessage] = useState('');
  const destination = channel === 'capter' ? trialLink(channel)
    : 'https://matchply.com' + COMPARISON_PATHS.es + (channel === 'compare' ? '' : '?via=' + channel);
  const text = drafts[channel][1] + (channel === 'workshop' ? '' : '\n\n' + destination);
  async function copy() {
    try { await navigator.clipboard.writeText(text); setMessage('Copiado. Revisa el texto antes de compartirlo.'); }
    catch { setMessage('Selecciona el texto y cópialo manualmente.'); }
  }
  return <section className="space-y-4 rounded-xl border border-subtle bg-surface p-5">
    <h3 className="font-display text-lg font-semibold">Captación por canal</h3>
    <p className="text-sm text-text-muted">Cada hito cuenta una vez por pestaña y canal. El guion indica que no se recibió ese dato. Abrir el correo solo inicia un borrador. Otra oferta registra una petición desde el editor. Los pagos confirmados se cuentan aparte.</p>
    {events ? <div className="overflow-x-auto">
      <table className="w-full whitespace-nowrap text-right text-sm tabular-nums">
        <thead><tr>{['Canal', ...CHANNEL_STAGES.map(stage => stageLabels[stage])].map(title =>
          <th key={title} scope="col" className="p-2 first:text-left">{title}</th>)}</tr></thead>
        <tbody>{CHANNELS.map(key => <tr key={key} className="border-t border-subtle">
          <th className="p-2 text-left font-medium" scope="row">{drafts[key][0]}</th>
          {CHANNEL_STAGES.map(stage => <td className="p-2" key={stage}>{events.find(e => e.x === channelEvent(key, stage))?.y ?? '—'}</td>)}
        </tr>)}</tbody>
      </table>
    </div> : <p className="text-sm text-text-muted">Medición por canal no disponible.</p>}
    <div className="flex flex-wrap items-center gap-3">
      <label htmlFor="channel" className="text-sm font-semibold">Preparar mensaje</label>
      <select id="channel" className="min-h-11 rounded-lg border border-control bg-surface px-3" value={channel}
        onChange={event => { setChannel(event.target.value as Channel); setMessage(''); }}>
        {CHANNELS.map(key => <option key={key} value={key}>{drafts[key][0]}</option>)}
      </select>
      <Button type="button" variant="secondary" onClick={copy}><Copy size={16} aria-hidden />Copiar mensaje</Button>
    </div>
    <p className="select-all whitespace-pre-line break-words rounded-lg bg-surface-muted p-4 text-sm leading-6">{text}</p>
    {channel === 'workshop' && <p className="break-words text-sm text-text-muted">Recurso para asistentes si la organización lo autoriza · {destination}</p>}
    <p className="text-xs text-text-muted" role="status">{message || 'Solo para revisión manual. Comparte por email tras recibir permiso y respeta las normas de cada comunidad.'}</p>
  </section>;
}
