import { sql } from 'drizzle-orm';
import { db } from '@/db';

/** Accounts, independent from anonymous Umami traffic. A guest may adapt before claiming. */
export default async function ActivationCohort() {
  const result = await db.execute(sql`
    with cohort as (
      select id, "firstValueAt", "stripeTrialUsedAt"
      from "user" where "createdAt" >= now() - interval '30 days' and not "isGuest" and role = 'user'
    ), events as (
      select e."userId", bool_or(event = 'paywall_view') as viewed, bool_or(event = 'checkout_started') as checkout,
        bool_or(event = 'subscription_paid') as paid
      from monetization_event e join cohort c on c.id = e."userId"
      where event in ('paywall_view','checkout_started','subscription_paid') and e."createdAt" >= now() - interval '30 days'
      group by e."userId"
    )
    select count(*)::int as accounts, count("firstValueAt")::int as adapted,
      count(*) filter (where viewed)::int as viewed, count(*) filter (where checkout)::int as checkout,
      count("stripeTrialUsedAt")::int as trials, count(*) filter (where paid)::int as paid
    from cohort c left join events e on e."userId" = c.id
  `);
  const data = result.rows[0] as Record<string, number>;
  const labels = { accounts: 'Cuentas', adapted: 'CV adaptado', viewed: 'Oferta de Pro', checkout: 'Compra iniciada', trials: 'Prueba Pro', paid: 'Primer pago' };
  return <section className="space-y-4 rounded-xl border border-subtle bg-surface p-5">
    <h2 className="font-display text-lg font-semibold">De registro a pago · cuentas de los últimos 30 días</h2>
    <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
      {Object.entries(labels).map(([key, label]) => <div key={key}>
        <dt className="text-sm text-text-muted">{label}</dt>
        <dd className="text-2xl font-semibold">{data[key]} {data.accounts > 0 && key !== 'accounts' &&
          <span className="text-sm font-normal text-text-muted">{(data[key] / data.accounts).toLocaleString('es-ES', { style: 'percent', maximumFractionDigits: 1 })}</span>}</dd>
      </div>)}
    </dl>
    <p className="text-xs leading-5 text-text-muted">Sobre todas las cuentas nuevas, sin invitados ni administradores. Los hitos pueden ocurrir en otro orden. Oferta, compra y pago dependen de la medición del experimento. Solo cuenta como pago una factura con importe positivo confirmada por Stripe. Sin atribución individual al canal.</p>
  </section>;
}
