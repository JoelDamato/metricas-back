const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { PGlite } = require('@electric-sql/pglite');
const { TEAM, canonicalCloser } = require('../modules/commercial-objectives/closer-report');

const MIGRATION = fs.readFileSync('supabase/migrations/20261221150000_closers_carola_ignacio_en_metricas.sql', 'utf8');

test('closer-report incluye a Carola e Ignacio y unifica sus alias', () => {
  assert.ok(TEAM.includes('Carola Damato'));
  assert.ok(TEAM.includes('Ignacio Joaquín Irusta'));
  assert.equal(canonicalCloser('Ignacio Irusta'), 'Ignacio Joaquín Irusta');
  assert.equal(canonicalCloser('ignacio joaquin irusta'), 'Ignacio Joaquín Irusta');
  assert.equal(canonicalCloser('Carola Damato'), 'Carola Damato');
});

test('la migración suma a Carola e Ignacio a las vistas de agenda y es idempotente', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create function metricas_normalize_closer_name(value text) returns text language sql immutable as $$ select coalesce(nullif(btrim(value),''),'Sin closer') $$;
      create table leads_raw(ghlid text, closer text, calendario_agendado text);
      create table closer_webinar_contacts_src(ghlid text);
      create view closer_webinar_contacts as
        select ghlid from leads_raw l
        where metricas_normalize_closer_name(l.closer) in ('Carlos Tu','Claudio Nicolini','Mauro Gaitan','Patricia Conti','Walter Alegre','Pablo Butera');
      insert into leads_raw values ('a','Carlos Tu',null),('b','Carola Damato',null),('c','Ignacio Irusta',null),('d','Ignacio Joaquín Irusta',null),('e','Soporte',null);
    `);
    assert.equal((await db.query('select count(*)::int n from closer_webinar_contacts')).rows[0].n, 1);
    await db.exec(MIGRATION);
    const names = async () => (await db.query('select ghlid from closer_webinar_contacts order by 1')).rows.map(r => r.ghlid);
    assert.deepEqual(await names(), ['a', 'b', 'c', 'd']);
    await db.exec(MIGRATION);
    assert.deepEqual(await names(), ['a', 'b', 'c', 'd']);
    const canon = (await db.query(`select metricas_normalize_closer_name('Ignacio Irusta') a, metricas_normalize_closer_name('ignacio joaquín irusta') b, metricas_normalize_closer_name('Pablo Butera VIE') c, metricas_normalize_closer_name(null) d`)).rows[0];
    assert.deepEqual(canon, { a: 'Ignacio Joaquín Irusta', b: 'Ignacio Joaquín Irusta', c: 'Pablo Butera', d: 'Sin closer' });
  } finally { await db.close(); }
});
