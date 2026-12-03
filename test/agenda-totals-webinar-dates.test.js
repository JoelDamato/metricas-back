const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { PGlite } = require('@electric-sql/pglite');

test('Totales incluye fechas Webinar como Closer sin reescribir comprobantes, orígenes ni meses anteriores', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create function metricas_normalize_closer_name(text) returns text language sql immutable as $$select $1$$;
      create table leads_raw(id text primary key, ghlid text, closer text, fecha_agenda timestamp, fecha_llamada timestamp, agendo text, origen text, origen_actual text, estrategia_a text, calendario_agendado text);
      create table closer_webinar_contacts(ghlid text primary key, agenda_date timestamp);
      create table comprobantes(id text primary key, ghlid text, tipo text, producto_format text, fecha_de_agendamiento timestamptz, f_venta timestamptz, f_acreditacion timestamptz, facturacion numeric, cash_collected numeric, origen text, estrategia_a text);
      create view comprobantes_cash_metricas as select * from comprobantes;
      create view agenda_comprobantes_origen_actual as select c.* from comprobantes_cash_metricas c;
      create view agenda_totales_base as select extract(year from l.fecha_agenda)::int anio,extract(month from l.fecha_agenda)::int mes,l.origen_actual origen,l.estrategia_a,count(*) total_agendados from leads_raw l where l.agendo='Agendo' and l.fecha_agenda is not null group by 1,2,3,4;
      create view agenda_totales_current_origin as
        with source_leads as (select * from leads_raw), sales as (select c.* from agenda_comprobantes_origen_actual c)
        select extract(year from fecha_de_agendamiento)::int anio,extract(month from fecha_de_agendamiento)::int mes,origen,estrategia_a,count(*) total_ventas
        from sales where tipo='Venta' and producto_format not ilike '%club%' and fecha_de_agendamiento is not null group by 1,2,3,4;
      create view agenda_totales_ultimo_origen as
        with source_leads as (select * from leads_raw)
        select extract(year from fecha_de_agendamiento)::int anio,extract(month from fecha_de_agendamiento)::int mes,origen,estrategia_a,count(*) total_ventas
        from comprobantes_cash_metricas c where tipo='Venta' and producto_format not ilike '%club%' and fecha_de_agendamiento is not null group by 1,2,3,4;
      insert into closer_webinar_contacts values ('new','2026-11-20'),('existing','2026-11-20'),('ambiguous',null),('csm','2026-11-20'),('old','2026-09-20'),('cancelled','2026-11-20');
      insert into leads_raw values
        ('new','new','Patricia Conti',null,'2026-11-20',null,'Original','VSL','A',null),
        ('existing','existing','Carlos Tu','2026-10-20','2026-11-20','Agendo','Original','ORG','B',null),
        ('ambiguous','ambiguous','Carlos Tu',null,'2026-11-20',null,'Original','VSL','A',null),
        ('csm','csm','Carlos Tu',null,'2026-11-20',null,'Original','VSL','A','Seguimiento CSM'),
        ('support','new','Soporte',null,'2026-11-20',null,'Original','VSL','A',null),
        ('old','old','Carlos Tu',null,'2026-09-20',null,'Original','VSL','A',null),
        ('cancelled','cancelled','Carlos Tu',null,'2026-11-20','No agendó','Original','VSL','A',null);
      insert into comprobantes values
        ('sale-new','new','Venta','MEG',null,'2026-11-21','2026-12-01',5000,1000,'VSL','A'),
        ('sale-existing','existing','Venta','MEG','2026-10-20','2026-11-21','2026-11-21',4000,800,'ORG','B'),
        ('sale-ambiguous','ambiguous','Venta','MEG',null,'2026-11-21','2026-11-21',3000,600,'VSL','A'),
        ('sale-old','old','Venta','MEG','2026-09-01','2026-09-21','2026-09-21',2000,400,'ORG','B'),
        ('club','new','Venta','Club',null,'2026-11-21','2026-11-21',100,100,'VSL','A'),
        ('collection','new','Cobranza','MEG',null,'2026-11-21','2026-11-21',0,300,'VSL','A');
      create materialized view mv_agenda_totales as select * from agenda_totales_current_origin;
      create unique index on mv_agenda_totales(anio,mes,origen,estrategia_a);
    `);
    const rawBefore = (await db.query('select * from comprobantes order by id')).rows;
    const leadsBefore = (await db.query('select * from leads_raw order by id')).rows;
    const historyBefore = (await db.query('select * from mv_agenda_totales where mes<10 order by mes')).rows;
    const migration = fs.readFileSync('supabase/migrations/20261202223000_agenda_totales_webinar_dates.sql', 'utf8');
    await db.exec(migration);
    await db.exec(migration);
    assert.deepEqual((await db.query('select * from comprobantes order by id')).rows, rawBefore);
    assert.deepEqual((await db.query('select * from leads_raw order by id')).rows, leadsBefore);
    assert.deepEqual((await db.query('select * from mv_agenda_totales where mes<10 order by mes')).rows, historyBefore);
    for (const view of ['mv_agenda_totales','agenda_totales_ultimo_origen']) {
      assert.equal(Number((await db.query(`select sum(total_ventas) n from ${view} where mes=11`)).rows[0].n), 1);
      assert.equal(Number((await db.query(`select sum(total_ventas) n from ${view} where mes=10`)).rows[0].n), 1);
    }
    const projected = (await db.query("select id,fecha_agenda::text,agendo,origen,origen_actual from agenda_metricas_leads order by id")).rows;
    assert.equal(projected.find(row=>row.id==='new').fecha_agenda, '2026-11-20 00:00:00');
    assert.equal(projected.find(row=>row.id==='new').agendo, 'Agendo');
    assert.equal(projected.find(row=>row.id==='new').origen_actual, 'VSL');
    assert.equal(projected.find(row=>row.id==='new').origen, 'Original');
    assert.equal(projected.find(row=>row.id==='existing').fecha_agenda, '2026-10-20 00:00:00');
    for (const id of ['ambiguous','csm','support','old']) assert.equal(projected.find(row=>row.id===id).fecha_agenda, null);
    assert.equal(projected.find(row=>row.id==='cancelled').agendo, 'No agendó');
    const financials = await db.query('select count(*) n,sum(cash_collected) cash,sum(facturacion) fact from agenda_metricas_comprobantes');
    assert.deepEqual(financials.rows, (await db.query('select count(*) n,sum(cash_collected) cash,sum(facturacion) fact from comprobantes')).rows);
    await db.exec(`create schema cron;
      create table cron.job(jobid bigint,jobname text,schedule text,command text);
      insert into cron.job values (2,'refresh-mv-metricas-agendas','10,25,40,55 * * * *','refresh materialized view concurrently public.mv_agenda_totales;');
      create function cron.schedule(text,text,text) returns bigint language sql as $$update cron.job set schedule=$2,command=$3 where jobname=$1 returning jobid$$;`);
    const fastRead = fs.readFileSync('supabase/migrations/20261202223500_mv_agenda_totales_ultimo_origen.sql','utf8');
    await db.exec(fastRead);
    await db.exec(fastRead);
    assert.deepEqual((await db.query('select * from mv_agenda_totales_ultimo_origen order by anio,mes,origen,estrategia_a')).rows,
      (await db.query('select * from agenda_totales_ultimo_origen order by anio,mes,origen,estrategia_a')).rows);
    const job = (await db.query('select * from cron.job')).rows[0];
    assert.equal(job.schedule,'10,25,40,55 * * * *');
    assert.equal(job.command.split('mv_agenda_totales_ultimo_origen').length-1,1);
    await db.exec('set role anon');
    await assert.rejects(db.query('select * from mv_agenda_totales_ultimo_origen'), /permission/);
    await assert.rejects(db.query('select * from agenda_metricas_comprobantes'), /permission/);
  } finally { await db.close(); }
});
