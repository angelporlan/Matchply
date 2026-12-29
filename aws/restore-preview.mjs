import { tables } from './snapshot-tables.mjs';
import pg from 'pg';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';

const { PREVIEW_HOST, AWS_PROFILE, AWS_REGION, AWS_BIN = 'aws' } = process.env;
const payload = readFileSync(0,'utf8').trimEnd().split('\n');
const records = new Map(tables.map(t => [t, []]));
let index = 0;
assert.deepEqual(JSON.parse(payload.pop()), ['complete']);
for (const line of payload) {
  const [name, data, count] = JSON.parse(line);
  if (name === 'count') {
    assert.equal(data, tables[index++]);
    assert.equal(records.get(data).length, count);
    continue;
  }
  assert.equal(name, tables[index]);
  if (name === 'user') {
    for (const key of ['passwordHash','guestTokenHash','stripeCustomerId','stripePriceId','stripeSubscriptionId']) assert(!Object.hasOwn(data,key));
  }
  if (['ai_job','job_research_run'].includes(name)) assert(!['queued','running'].includes(data.status));
  // Preserve PostgreSQL numeric precision, including values nested in JSON.
  records.get(name).push(line.slice(line.indexOf(',')+1,-1));
}
assert.equal(index,tables.length);
const counts = Object.fromEntries([...records].map(([t,rows])=>[t,rows.length]));
if (process.argv[2] === '--verify') {
  console.log(counts);
  process.exit(0);
}
assert.equal(process.argv[2], '--restore-private-preview');
assert.equal(AWS_REGION, 'eu-north-1');
const credentials = JSON.parse(execFileSync(AWS_BIN, ['--region',AWS_REGION,'--profile',AWS_PROFILE,'amplifygen3','db','token','--app','matchply-aws-trial','--env','preview','--output','json'], {encoding:'utf8'}));
const {host,port,user,database,token} = credentials;
assert.equal(host,PREVIEW_HOST);
assert(host.endsWith('--matchply-aws-trial.db.amplify.app'));
const client = new pg.Client({host,port,user,database,password:token,ssl:{rejectUnauthorized:true},connectionTimeoutMillis:15000});
const q = pg.escapeIdentifier;
let phase='connect';
try {
  await client.connect();
  await client.query('BEGIN');
  await client.query("SET LOCAL lock_timeout='3s'");
  const security = await client.query("SELECT count(*) FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind='r' AND (NOT relrowsecurity OR has_table_privilege('anon',oid,'SELECT') OR has_table_privilege('authenticated',oid,'SELECT'))");
  assert.equal(Number(security.rows[0].count),0);
  for (const [table,rows] of records) {
    phase=table;
    const rel='public.'+q(table);
    const key=table==='plan_config'?'id':table==='plan_config_history'?'version':null;
    if (!key) assert.equal((await client.query('SELECT 1 FROM '+rel+' LIMIT 1')).rowCount,0);
    if (rows.length) {
      const cols=Object.keys(JSON.parse(rows[0]));
      const names=cols.map(q).join(',');
      const conflict=key?' ON CONFLICT ('+q(key)+') DO UPDATE SET '+cols.filter(c=>c!==key).map(c=>q(c)+'=excluded.'+q(c)).join(','):'';
      for(let offset=0;offset<rows.length;offset+=100) {
        const batch=rows.slice(offset,offset+100);
        const result=await client.query('INSERT INTO '+rel+' ('+names+') SELECT '+names+' FROM json_populate_recordset(NULL::'+rel+', $1::json)'+conflict,['['+batch.join(',')+']']);
        assert.equal(result.rowCount,batch.length);
      }
    }
    const result=await client.query('SELECT count(*) FROM '+rel);
    assert.equal(Number(result.rows[0].count),rows.length);
  }
  await client.query('COMMIT');
  console.log(counts);
} catch(error) {
  await client.query('ROLLBACK').catch(()=>{});
  console.error('Snapshot aborted',phase,error.code || 'precondition failed');
  process.exitCode=1;
} finally { await client.end(); }
