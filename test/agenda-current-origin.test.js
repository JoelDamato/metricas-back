const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs');
const {PGlite}=require('@electric-sql/pglite');
test('agenda origin migrates leads and receipts with a fixed October cutoff and no duplicate amounts',async()=>{
 const db=new PGlite();try{
 await db.exec(`create role anon;create role authenticated;create role service_role;
 create table leads_raw(ghlid text,origen text,origen_actual text,agendo text,fecha_agenda date);
 create table comprobantes_cash_metricas(id text,ghlid text,origen text,amount numeric,fecha_de_agendamiento date);
 insert into leads_raw values ('a','ORG','GPT','Agendo','2026-10-27'),('b','VSL',null,'Agendo','2026-10-27'),('dup','ORG','GPT','','2026-10-27'),('dup','VSL','GPT','','2026-10-27'),('conflict','ORG','GPT','','2026-10-27'),('conflict','ORG','APSET','','2026-10-27');
 insert into comprobantes_cash_metricas values ('1','a','ORG',10,'2026-10-27'),('2','b','VSL',20,'2026-10-27'),('3','dup','VSL',30,'2026-10-27'),('4','conflict','ORG',40,'2026-10-27'),('5','absent','ORG',50,'2026-10-27');
 create view agenda_totales_base as select coalesce(l.origen,'Sin origen') origen,extract(year from l.fecha_agenda) anio,extract(month from l.fecha_agenda) mes,count(*) filter(where l.agendo='Agendo') total_agendados from leads_raw l cross join (values (1)) qualifier(origen) group by l.origen,l.fecha_agenda;
 create view agenda_totales as select * from agenda_totales_base;
 -- Both production views include lead and receipt calculations.
 create or replace view agenda_totales_base as select coalesce(l.origen,'Sin origen') origen,extract(year from l.fecha_agenda) anio,extract(month from l.fecha_agenda) mes,count(*) filter(where l.agendo='Agendo') total_agendados,(select sum(c.amount) from comprobantes_cash_metricas c) amount from leads_raw l cross join (values (1)) qualifier(origen) group by l.origen,l.fecha_agenda;
 drop view agenda_totales;
 create view agenda_totales as select b.*, (select count(*) from leads_raw l where l.origen=b.origen) lead_count,(select sum(c.amount) from comprobantes_cash_metricas c where c.origen=b.origen) attributed_amount from agenda_totales_base b;`);
 await db.exec(`insert into leads_raw values ('old','ORG','GPT','Agendo','2026-09-30');insert into comprobantes_cash_metricas values ('6','old','ORG',60,'2026-09-30');`);
 const migration=fs.readFileSync('supabase/migrations/20261027170000_agenda_totales_current_origin.sql','utf8');
 await db.exec(migration);
 let rows=(await db.query('select * from agenda_totales')).rows;
 assert.equal(rows.find(r=>r.origen==='GPT').total_agendados,1);
 assert.equal(rows.find(r=>r.origen==='Sin origen').total_agendados,1);
 assert.equal(rows.find(r=>r.origen==='ORG').total_agendados,1);assert(!rows.some(r=>r.origen==='VSL'));
 const receipts=(await db.query('select * from agenda_comprobantes_origen_actual order by id')).rows;
 assert.equal(receipts.length,6);assert.deepEqual(receipts.map(r=>r.origen),['GPT',null,'GPT',null,null,'ORG']);
 assert.equal(receipts.reduce((sum,r)=>sum+Number(r.amount),0),210);
 await db.exec(migration); // Safe re-run; source column names and API shape stay stable.
 assert.equal((await db.query('select count(*)::int n from agenda_comprobantes_origen_actual')).rows[0].n,6);
 await db.exec('set role authenticated');await assert.rejects(db.query('select * from agenda_comprobantes_origen_actual'),/permission denied/);
 }finally{await db.close();}
});
