import { getActivationCohort, type CohortDays } from '@/lib/admin/activation-cohort';
import type { UmamiPeriod } from '@/lib/admin/umami-api';

const labels = {
  accounts: 'Cuentas', adapted: 'CV adaptado', downloaded: 'PDF descargado', viewed: 'Oferta de Pro',
  cta: 'Clic en Pro', checkout: 'Compra iniciada', trials: 'Prueba Pro', paid: 'Primer pago',
};
function percent(value: number, total: number) {
  return (value / total).toLocaleString('es-ES', { style: 'percent', maximumFractionDigits: 1 });
}

export default async function ActivationCohort({ days, period }: { days: CohortDays; period: UmamiPeriod }) {
  const data = await getActivationCohort(days);
  return <section className="space-y-4 rounded-xl border border-subtle bg-surface p-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="font-display text-lg font-semibold">De registro a pago · cuentas de los últimos {days} días</h2>
      <form method="get" aria-label="Antigüedad de las cuentas" className="flex gap-2">
        <input type="hidden" name="period" value={period} />
        {([30, 90] as const).map(value => <button key={value} type="submit" name="cohort" value={value}
          aria-pressed={days === value} className="min-h-11 rounded-full border border-control px-4 text-sm font-medium aria-pressed:bg-surface-muted aria-pressed:font-bold">
          {value} días
        </button>)}
      </form>
    </div>
    <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4 xl:grid-cols-8">
      {(Object.keys(labels) as Array<keyof typeof labels>).map(key => <div key={key}>
        <dt className="text-sm text-text-muted">{labels[key]}</dt>
        <dd className="text-2xl font-semibold tabular-nums">{data[key]} {data.accounts > 0 && key !== 'accounts' &&
          <span className="text-sm font-normal text-text-muted">{percent(data[key], data.accounts)}</span>}</dd>
      </div>)}
    </dl>
    <div className="rounded-lg bg-surface-muted p-4 text-sm leading-6">
      <h3 className="font-display text-base font-semibold">Segunda oferta en siete días</h3>
      {data.mature ? <p>
        <strong>{data.repeated} de {data.mature} cuentas ({percent(data.repeated, data.mature)})</strong> conservan
        al menos dos ofertas, con una nueva en la semana posterior a la primera adaptación.
        {data.repeated > 0 && <> De estas, <strong>{data.repeatCheckout}</strong> iniciaron la compra y <strong>{data.repeatPaid}</strong> tienen un pago registrado.</>}
      </p> : <p>Aún no hay cuentas con siete días completos desde su primera adaptación.</p>}
      <p className="mt-1 text-text-muted">Solo cuentan las fichas que se conservan de esa primera semana o anteriores. Guardar una oferta no demuestra que se haya enviado la candidatura.</p>
    </div>
    <p className="text-xs leading-5 text-text-muted">Una sola observación por cuenta e hito, sin invitados ni administradores. Se incluye el trabajo anterior al registro que se guardó con la cuenta. Los hitos pueden ocurrir en otro orden. La oferta, el clic, la compra y el pago dependen de la medición del experimento. Solo cuenta como pago una factura con importe positivo confirmada por Stripe. Sin atribución individual al canal.</p>
  </section>;
}
