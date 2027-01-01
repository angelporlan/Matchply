import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import pg from 'pg';

const database = process.env.RADAR_TEST_DATABASE_URL;
test('0053 preserves overlapping results and 0052 skills, never opts in an old search, allows just one announcement', { skip: !database }, async () => {
  const url = new URL(database!);
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) && url.pathname.includes('test'));
  const migration = await readFile('drizzle/0053_for_you.sql', 'utf8');
  const db = new pg.Client({ connectionString: database });
  await db.connect();
  try {
    await db.query(`begin;
      set local search_path = pg_temp;
      create temp table radar_item (id integer primary key, "userId" integer, "checkStatus" text, "checkedAt" timestamp, "dismissedAt" timestamp, "publicSkills" text[]);
      create temp table radar_search (id integer primary key);
      create temp table radar_result ("seriesId" integer, "itemId" integer);
      insert into radar_search values (1);
      insert into radar_item (id, "publicSkills") values (8, array['Go']);
      insert into radar_result values (1,8),(2,8)`);
    await db.query(migration);
    await db.query(migration);
    assert.deepEqual((await db.query('select "enabledAt", "nextRunAt", "lastJobId" from radar_search')).rows,
      [{ enabledAt: null, nextRunAt: null, lastJobId: null }]);
    assert.deepEqual((await db.query('select "publicSkills", requirements, "firstActiveAt" from radar_item')).rows,
      [{ publicSkills: ['Go'], requirements: null, firstActiveAt: null }]);
    assert.equal((await db.query('select * from radar_result where announced')).rowCount, 0);
    await db.query('update radar_result set announced = true where "seriesId" = 2');
    await assert.rejects(db.query('update radar_result set announced = true where "seriesId" = 1'), { code: '23505' });
  } finally {
    await db.query('rollback');
    await db.end();
  }
});

test('0054 leaves the career profile intact and keeps opt-in English limits on reapplication', { skip: !database }, async () => {
  const url = new URL(database!);
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) && url.pathname.includes('test'));
  const migration = await readFile('drizzle/0054_radar_preferences.sql', 'utf8');
  const db = new pg.Client({ connectionString: database });
  await db.connect();
  try {
    await db.query(`begin;
      set local search_path = pg_temp;
      create temp table "user" (id integer primary key, "careerProfile" jsonb);
      insert into "user" values (1, '{"experienceYears": 0}')`);
    await db.query(migration);
    assert.equal((await db.query('select "radarPreferences" from "user"')).rows[0].radarPreferences, null);
    await db.query(`update "user" set "radarPreferences" = '{"maxEnglish":"b2"}'`);
    await db.query(migration);
    assert.deepEqual((await db.query('select * from "user"')).rows,
      [{ id: 1, careerProfile: { experienceYears: 0 }, radarPreferences: { maxEnglish: 'b2' } }]);
  } finally {
    await db.query('rollback');
    await db.end();
  }
});
