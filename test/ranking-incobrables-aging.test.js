const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs');
const {PGlite}=require('@electric-sql/pglite');
test('ranking applies client aging without changing balances, sales, cash or attributing collections twice',async()=>{
 const db=new PGlite();try{
 await db.exec(`create role anon;create role authenticated;create role service_role;
 create table leads_raw(id text primary key,ghlid text);
 create table comprobantes(id text primary key,cliente text,ghlid text,venta_relacionada text,tipo text,estado text,rebotar_pago boolean,cash_collected numeric,cash_collected_neto numeric,f_acreditacion timestamptz,f_venta timestamptz,facturacion numeric,monto_incobrable numeric,responsable_venta text,creado_por text,producto_format text);
 create view comprobantes_cash_metricas as select * from comprobantes;
 create function metricas_is_non_club_product(p text) returns boolean language sql immutable as $$select p not ilike '%club%'$$;
 create function metricas_is_valid_sale_product(p text) returns boolean language sql immutable as $$select p is not null and p not ilike '%club%'$$;`);
 const source=fs.readFileSync('supabase/migrations/20260602193010_use_responsable_venta_for_closer_views.sql','utf8').split('CREATE OR REPLACE VIEW public.agenda_detalle_por_origen_closer AS')[0];await db.exec(source.replace('FROM public.comprobantes c','FROM public.comprobantes_cash_metricas c'));
 await db.exec(`insert into leads_raw values('l1','client1'),('duplicate','client1');`);
 const day="(now() at time zone 'America/Argentina/Buenos_Aires')::date";
 for(const [id,age,amount,status='Conciliado',bounce=false,type='Venta',product='MEG'] of [['old',61,600],['boundary',60,600],['recent',59,600],['zero',90,0],['pending',90,600,'Pendiente'],['bounce',90,600,'Conciliado',true],['club',90,600,'Conciliado',false,'Venta','Club'],['missing',null,600]]){
 await db.query(`insert into comprobantes values($1,$1,null,null,$2,$3,$4,400,400,${age===null?'null':`(${day} - ${age})::timestamp at time zone 'America/Argentina/Buenos_Aires'`},'2026-01-01',1000,$5,'Closer',null,$6)`,[id,type,status,bounce,amount,product]);}
 const snapshot=(await db.query('select * from comprobantes order by id')).rows;
 const before=(await db.query('select * from ranking_closers_mensual')).rows[0];
 const migration=fs.readFileSync('supabase/migrations/20261019180000_ranking_incobrables_aging.sql','utf8');await db.exec(migration);
 let after=(await db.query('select * from ranking_closers_mensual')).rows[0];assert.equal(Number(after.monto_incobrable_total),600);
 for(const field of ['total_ventas','facturacion_total','cash_collected_total','ranking_posicion'])assert.equal(after[field],before[field]);
 assert.deepEqual((await db.query('select * from comprobantes order by id')).rows,snapshot);
 // A recent pending collection does not reset aging; reconciliation does, even when linked without client ID.
 await db.exec(`insert into comprobantes(id,venta_relacionada,tipo,estado,cash_collected,f_acreditacion,monto_incobrable) values('payment','old','Cobranza','Pendiente',100,now(),999);`);
 assert.equal(Number((await db.query('select monto_incobrable_total from ranking_closers_mensual')).rows[0].monto_incobrable_total),600);
 await db.exec("update comprobantes set estado='Conciliado' where id='payment'");
 assert.equal(Number((await db.query('select monto_incobrable_total from ranking_closers_mensual')).rows[0].monto_incobrable_total),0);
 // Duplicate CRM identities resolve through GHL; another sale's recent payment resets the client's clock.
 await db.exec(`update comprobantes set cliente='l1' where id='old';insert into comprobantes(id,cliente,tipo,estado,cash_collected,f_acreditacion) values('second','duplicate','Venta','Conciliado',100,now());`);
 await db.exec("delete from comprobantes where id='payment'");
 assert.equal(Number((await db.query('select monto_incobrable_total from ranking_closers_mensual')).rows[0].monto_incobrable_total),0);
 await db.exec(migration); // idempotent
 }finally{await db.close();}
});

test('ranking derives overdue debt from effective receipts even when legacy totals are zero or stale',async()=>{
 const db=new PGlite();try{
 await db.exec(`create role anon;create role authenticated;create role service_role;
 create table leads_raw(id text primary key,ghlid text);
 create table comprobantes(id text primary key,cliente text,ghlid text,venta_relacionada text,tipo text,estado text,rebotar_pago boolean,cash_collected numeric,cash_collected_neto numeric,f_acreditacion timestamptz,f_venta timestamptz,facturacion numeric,monto_incobrable numeric,responsable_venta text,creado_por text,producto_format text);
 create view comprobantes_cash_metricas as select * from comprobantes;
 create function metricas_is_non_club_product(p text) returns boolean language sql immutable as $$select p not ilike '%club%'$$;
 create function metricas_is_valid_sale_product(p text) returns boolean language sql immutable as $$select p is not null and p not ilike '%club%'$$;`);
 const source=fs.readFileSync('supabase/migrations/20260602193010_use_responsable_venta_for_closer_views.sql','utf8').split('CREATE OR REPLACE VIEW public.agenda_detalle_por_origen_closer AS')[0];
 await db.exec(source.replace('FROM public.comprobantes c','FROM public.comprobantes_cash_metricas c'));
 await db.exec(fs.readFileSync('supabase/migrations/20261019180000_ranking_incobrables_aging.sql','utf8'));
 for(const [id,invoice,paid,age,legacy,product] of [
  ['sergio',3950,116,207,0,'MEG'],['florencia',3500,264.9,112,0,'MEG'],['lorenzo',330.03,330.03,115,0,'MEG'],
  ['boundary',1000,100,60,900,'MEG'],['no-date',1000,100,null,900,'MEG'],['club',1000,100,90,900,'Club']
 ]) await db.query(`insert into comprobantes(id,tipo,estado,cash_collected,f_acreditacion,f_venta,facturacion,monto_incobrable,responsable_venta,producto_format) values($1,'Venta','Conciliado',$2,${age===null?'null':`now()-interval '${age} days'`},'2026-03-01',$3,$4,'Patricia Conti',$5)`,[id,paid,invoice,legacy,product]);
 const before=(await db.query('select * from ranking_closers_mensual')).rows;
 const snapshot=(await db.query('select * from comprobantes order by id')).rows;
 const migration=fs.readFileSync('supabase/migrations/20261020120000_ranking_incobrables_live_balance.sql','utf8');
 await db.exec(migration);
 const debt=async id=>Number((await db.query('select monto_incobrable from comprobantes_ranking_metricas where id=$1',[id])).rows[0].monto_incobrable);
 assert.equal(await debt('sergio'),3834);assert.equal(await debt('florencia'),3235.1);assert.equal(await debt('lorenzo'),0);
 assert.equal(await debt('boundary'),0);assert.equal(await debt('no-date'),0);
 const after=(await db.query('select * from ranking_closers_mensual')).rows;
 assert.equal(Number(after[0].monto_incobrable_total),7069.1);
 for(const field of ['total_ventas','facturacion_total','cash_collected_total','ranking_posicion'])assert.equal(after[0][field],before[0][field]);
 assert.deepEqual((await db.query('select * from comprobantes order by id')).rows,snapshot);
 await db.exec(`insert into comprobantes(id,venta_relacionada,tipo,estado,cash_collected,f_acreditacion,rebotar_pago) values
 ('pending','sergio','Cobranza','Pendiente',500,now(),false),
 ('bounced','sergio','Cobranza','Conciliado',500,now(),true),
 ('future','sergio','Cobranza','Conciliado',500,now()+interval '2 days',false),
 ('old-payment','sergio','Cobranza','Conciliado',100,now()-interval '90 days',false);`);
 assert.equal(await debt('sergio'),3734);
 // A return reduces invoiced debt but cash refunded is no longer paid toward the sale.
 await db.exec(`insert into comprobantes(id,venta_relacionada,tipo,estado,cash_collected,facturacion,f_acreditacion) values
 ('return','sergio','Devolución','Conciliado',50,1000,now()),
 ('pending-return','sergio','Devolucion','Pendiente',0,1000,now());`);
 assert.equal(await debt('sergio'),2784);
 await db.exec("update comprobantes set estado='Conciliado' where id='pending'");
 assert.equal(await debt('sergio'),0);
 await db.exec("update comprobantes set facturacion=100 where id='florencia'");assert.equal(await debt('florencia'),0);
 // Historical collections without a sale link resolve through the unique GHL client,
 // including duplicate CRM lead IDs; ambiguous attribution is exposed for review.
 await db.exec(`insert into leads_raw values('a','historical'),('b','historical');
 insert into comprobantes(id,cliente,tipo,estado,cash_collected,facturacion,f_acreditacion,monto_incobrable)
 values ('historical-sale','a','Venta','Conciliado',100,1000,now()-interval '100 days',0),
 ('unlinked-payment','b','Cobranza','Conciliado',250,0,now()-interval '90 days',0);`);
 assert.equal(await debt('historical-sale'),650);
 await db.exec(`insert into comprobantes(id,ghlid,tipo,estado,cash_collected,facturacion,f_acreditacion)
 values ('another-sale','historical','Venta','Conciliado',100,1000,now()-interval '100 days');`);
 assert.equal(await debt('historical-sale'),0);
 assert.equal((await db.query("select requiere_revision from ranking_saldo_venta where id='historical-sale'")).rows[0].requiere_revision,true);
 await db.exec("update comprobantes set venta_relacionada='historical-sale' where id='unlinked-payment'");
 assert.equal(await debt('historical-sale'),650);
 assert.equal(await debt('another-sale'),900);
 await db.exec(migration);
 assert.equal(await debt('sergio'),0);
 }finally{await db.close();}
});
