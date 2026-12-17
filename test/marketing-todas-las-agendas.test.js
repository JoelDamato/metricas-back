// SOL-261216-56: Marketing cuenta las mismas agendas que Agendas Totales y muestra los sin origen.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PGlite } = require('@electric-sql/pglite');

const migration = fs.readFileSync(path.join(__dirname, '../supabase/migrations/20261216180000_marketing_todas_las_agendas.sql'), 'utf8');

test('kpi_marketing_diario cuenta agendas de webinar y sin origen; cash y ventas no suman comprobantes sin origen', async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role;
      create table leads_raw(id text, ghlid text, last_edited_time timestamptz, created_time timestamptz, fecha_agenda timestamp,
        fecha_llamada date, aplica text, agendo text, call_confirm text, llamada_cc text, llamada_meg text, cc_whatsapp text, origen_actual text);
      create table webinar(ghlid text, agenda_date date);
      create view agenda_metricas_leads as select l.id, l.ghlid, l.aplica,
        case when w.agenda_date is not null and l.fecha_llamada is not null and nullif(btrim(l.agendo),'') is null then 'Agendo' else l.agendo end agendo,
        case when w.agenda_date is not null then coalesce(l.fecha_agenda, l.fecha_llamada::timestamp) else l.fecha_agenda end fecha_agenda,
        l.call_confirm, l.llamada_cc, l.llamada_meg, l.cc_whatsapp, l.origen_actual
        from leads_raw l left join webinar w on w.ghlid = l.ghlid;
      create table comprobantes_cash_metricas(ghlid text, f_acreditacion date, fecha_de_agendamiento date, producto_format text,
        cash_collected numeric, facturacion numeric, tipo text, estado_cc text);
      insert into leads_raw values
        ('1','a',now(),now(),'2026-11-03 10:00',null,'Aplica','Agendo',null,null,'Efectuada',null,'Postulación MEG - VSL'),
        ('2','b',now(),now(),'2026-11-03 11:00',null,'Aplica','Agendo',null,null,null,null,''),
        ('3','c',now(),now(),null,'2026-11-04','Aplica',null,'Exitoso',null,'Efectuada',null,'Webinar'),
        ('4','d',now(),now(),'2026-11-05 09:00',null,null,'',null,null,null,null,'ORG');
      insert into webinar values ('c','2026-11-04');
      insert into comprobantes_cash_metricas values
        ('a','2026-11-03','2026-11-03','MEG',100,300,'Venta','No exitoso'),
        ('b','2026-11-03','2026-11-03','MEG',50,50,'Venta','No exitoso'),
        ('zz','2026-11-03','2026-11-03','MEG',70,70,'Venta','No exitoso');`);
    await db.exec(migration);
    const { rows } = await db.query(`select origen, sum(reuniones_agendadas)::int agendas, sum(agendas_aplicables)::int aplic,
      sum(cash_collected)::int cash, sum(ventas_totales)::int ventas from kpi_marketing_diario group by origen order by origen`);
    const by = Object.fromEntries(rows.map(r => [r.origen, r]));
    assert.equal(by['Sin origen'].agendas, 1, 'el lead sin origen_actual aparece como Sin origen');
    assert.equal(by.Webinar.agendas, 1, 'el agendado de webinar con sólo fecha_llamada cuenta');
    assert.equal(by.VSL.agendas, 1);
    assert.equal(by.ORG.agendas, 0, 'una fecha de agenda sin Agendó no cuenta como agenda, igual que Agendas Totales');
    assert.equal(rows.reduce((a, r) => a + r.agendas, 0), 3);
    assert.equal(by.VSL.cash, 100);
    assert.equal(by['Sin origen'].cash, 0, 'los comprobantes sin origen siguen fuera del cash');
    assert.equal(rows.reduce((a, r) => a + r.ventas, 0), 1);
  } finally {
    await db.close();
  }
});

test('el detalle de agendas sale de la misma base que Agendas Totales y el filtro ofrece Sin origen', () => {
  const source = fs.readFileSync(path.join(__dirname, '../modules/metricasv2/services/supabase.service.js'), 'utf8');
  assert.match(source, /return listAllRows\('agenda_metricas_leads', \{/);
  assert.match(source, /MARKETING_SIN_ORIGEN\]\)\]\.sort/);
  assert.match(source, /if \(!matchesMarketingLeadOrigin\(row, leadByGhlId, origen\)\) return;/);
});
