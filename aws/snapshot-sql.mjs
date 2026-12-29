import { tables } from './snapshot-tables.mjs';

// Run via psql -X -qAt -v ON_ERROR_STOP=1. No credential columns cross SSH.
console.log("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY; SET LOCAL lock_timeout='3s'; SET LOCAL statement_timeout='30s';");
for (const table of tables) {
  const name = 'public."' + table + '"';
  let row = 'to_jsonb(t)';
  if (table === 'user') row += " - ARRAY['passwordHash','guestTokenHash','stripeCustomerId','stripePriceId','stripeSubscriptionId']";
  if (['ai_job','job_research_run'].includes(table)) {
    row += " || CASE WHEN status IN ('queued','running') THEN jsonb_build_object('status','failed','leaseUntil',null,'nextAttemptAt',null) ELSE '{}'::jsonb END";
  }
  console.log("SELECT json_build_array('" + table + "'," + row + ") FROM " + name + " t;");
  console.log("SELECT json_build_array('count','" + table + "',count(*)) FROM " + name + ";");
}
console.log("COMMIT; SELECT json_build_array('complete');");
