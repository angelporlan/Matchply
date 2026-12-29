// Stream a consistent snapshot between two *different* databases, never to disk.
// Run only after enabling private access and migrating the empty preview.
import pg from 'pg';
const { SOURCE_READ_URL, PREVIEW_WRITE_URL, PREVIEW_HOST } = process.env;
const source = new URL(SOURCE_READ_URL);
const target = new URL(PREVIEW_WRITE_URL);
const local = url => ['localhost','127.0.0.1'].includes(url.hostname);
if (target.hostname !== PREVIEW_HOST || (local(target) && !target.pathname.endsWith('_preview_test')) ||
    (!local(target) && !target.hostname.endsWith('.db.amplify.app')) ||
    [target, source].some(u => !local(u) && u.searchParams.get('sslmode') !== 'verify-full') ||
    (target.host === source.host && target.pathname === source.pathname)) {
  throw Error('Expected separate verified preview and read-only source');
}
const tables = `user user_avatar cv cv_photo cv_optimization cv_variant company company_icon user_company
job_offer cv_export cv_export_data application_event application_answer application_form profile_evidence
person person_avatar person_company person_offer person_thread person_import person_message person_ai_result
company_note application_view job_research_run job_research_agent_run job_research_source research_quota_period
prompt ai_runtime_config ai_runtime_config_history ai_job ai_run_stat ai_request_usage plan_config
plan_config_history usage_period usage_operation usage_item cv_plan_selection monetization_assignment monetization_event`.split(/\s+/);
const input = new pg.Client({ connectionString: SOURCE_READ_URL, application_name: 'matchply-preview-reader' });
// The CLI can emit libpq's sslrootcert=system. Node uses its trust store instead.
if (!local(target)) target.searchParams.delete('sslrootcert');
const output = new pg.Client({ connectionString: target.href, application_name: 'matchply-preview-writer' });
const quote = pg.escapeIdentifier;
const counts = {};
let phase = 'connect';
try {
  await input.connect();
  await input.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  await output.connect();
  await output.query('BEGIN');
  const dbId = async client => (await client.query('SELECT current_database() AS name, inet_server_addr() AS host, inet_server_port() AS port')).rows[0];
  if (JSON.stringify(await dbId(input)) === JSON.stringify(await dbId(output))) throw Error('Same server and database');
  const marker = await output.query("SELECT to_regclass('public.matchply_aws_private_preview') AS ready");
  if (!marker.rows[0].ready) throw Error('Missing private preview marker');
  for (const table of tables) {
    phase = table;
    const rel = 'public.' + quote(table);
    const { rows } = await input.query("SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 ORDER BY ordinal_position", [table]);
    const cols = rows.map(r => r.column_name).filter(c => !/^(passwordHash|guestTokenHash|stripeCustomerId|stripeSubscriptionId|stripePriceId)$/.test(c));
    if (!cols.length) throw Error('Missing source relation');
    const names = cols.map(quote).join(',');
    // Drizzle seeds plan defaults during migrations, even on a fresh database.
    const key = table === 'plan_config' ? 'id' : table === 'plan_config_history' ? 'version' : null;
    const conflict = key ? ' ON CONFLICT ('+quote(key)+') DO UPDATE SET '+cols.filter(c => c !== key)
      .map(c => quote(c)+'=excluded.'+quote(c)).join(',') : '';
    if (!key && (await output.query('SELECT 1 FROM '+rel+' LIMIT 1')).rowCount) throw Error('Expected empty target');
    const projection = cols.map(c => c === 'status' && ['ai_job','job_research_run'].includes(table)
      ? "CASE WHEN status IN ('queued','running') THEN 'failed' ELSE status END AS status" : quote(c)).join(',');
    await input.query('DECLARE preview_rows NO SCROLL CURSOR FOR SELECT row_to_json(r)::text AS doc FROM (SELECT '+projection+' FROM '+rel+') r');
    let copied = 0;
    for (;;) {
      const batch = await input.query('FETCH FORWARD 8 FROM preview_rows');
      if (!batch.rowCount) break;
      const json = '[' + batch.rows.map(row => row.doc).join(',') + ']';
      const insert = await output.query('INSERT INTO '+rel+' ('+names+') SELECT '+names+' FROM json_populate_recordset(NULL::'+rel+', $1::json)'+conflict, [json]);
      if (insert.rowCount !== batch.rowCount) throw Error('Incomplete batch');
      copied += insert.rowCount;
    }
    await input.query('CLOSE preview_rows');
    const count = async client => Number((await client.query('SELECT count(*) FROM '+rel)).rows[0].count);
    if (await count(input) !== copied || await count(output) !== copied) throw Error('Count mismatch');
    counts[table] = copied;
  }
  await input.query('COMMIT');
  await output.query('COMMIT');
  console.log(JSON.stringify(counts));
} catch (error) {
  await Promise.allSettled([input.query('ROLLBACK'),output.query('ROLLBACK')]);
  console.error('Snapshot aborted', phase, error.code || 'precondition failed');
  process.exitCode = 1;
} finally {
  await Promise.allSettled([input.end(),output.end()]);
}
