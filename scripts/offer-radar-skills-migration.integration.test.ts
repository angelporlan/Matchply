import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import pg from 'pg';

const database = process.env.RADAR_TEST_DATABASE_URL;
test('0052 adds nullable public skills without changing older results and safely runs twice', { skip: !database }, async () => {
  const url = new URL(database!);
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) && url.pathname.includes('test'));
  const migration = await readFile('drizzle/0052_radar_public_skills.sql', 'utf8');
  const client = new pg.Client({ connectionString: database });
  await client.connect();
  try {
    await client.query('begin');
    await client.query('set local search_path = pg_temp');
    await client.query('create temp table radar_item (id integer primary key, card jsonb not null) on commit drop');
    await client.query('insert into radar_item (id, card) values (1, $1)', [{ title: 'Engineer' }]);
    await client.query(migration);
    const fetch = async () => (await client.query('select id, card, "publicSkills" from radar_item')).rows;
    assert.deepEqual(await fetch(), [{ id: 1, card: { title: 'Engineer' }, publicSkills: null }]);
    await client.query('update radar_item set "publicSkills"=$1 where id=1', [['C++', 'Power BI']]);
    await client.query(migration);
    assert.deepEqual(await fetch(), [{ id: 1, card: { title: 'Engineer' }, publicSkills: ['C++', 'Power BI'] }]);
  } finally {
    await client.query('rollback');
    await client.end();
  }
});
