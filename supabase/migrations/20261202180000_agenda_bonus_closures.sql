-- Monthly entitlements are immutable. Approval is a separate ledger operation.
begin;
create table public.agenda_bonus_closures (
 month_key text primary key check(month_key ~ '^20[0-9]{2}-(0[1-9]|1[0-2])$'),
 captured_at timestamptz not null,
 closed_at timestamptz not null default now(),
 basis text not null check(length(basis) between 1 and 200),
 version integer not null,
 awards jsonb not null check(jsonb_typeof(awards)='array'),
 reviews jsonb not null check(jsonb_typeof(reviews)='array'),
 evidence jsonb not null check(jsonb_typeof(evidence)='object')
);
alter table public.agenda_bonus_closures enable row level security;
revoke all on public.agenda_bonus_closures from public,anon,authenticated,service_role;
grant select on public.agenda_bonus_closures to service_role;

create function public.agenda_bonus_close(p_month text,p_data jsonb) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare saved agenda_bonus_closures%rowtype; award jsonb;
begin
 if p_month is null or p_month !~ '^20[0-9]{2}-(0[1-9]|1[0-2])$'
 or p_month >= to_char(now() at time zone 'America/Argentina/Buenos_Aires','YYYY-MM') then
  raise exception 'Sólo se cierran meses terminados en Argentina';
 end if;
 -- Serializes first close across instances and retries. Never overwrites a close.
 perform pg_advisory_xact_lock(hashtextextended('agenda-bonus-close:'||p_month,0));
 select * into saved from agenda_bonus_closures where month_key=p_month;
 if found then return to_jsonb(saved)-'evidence';end if;
 if jsonb_typeof(p_data->'awards') is distinct from 'array' then raise exception 'Faltan los bonos del cierre';end if;
 if (p_data->>'captured_at')::timestamptz > now()+interval '5 minutes' then raise exception 'Fecha de captura inválida';end if;
 for award in select value from jsonb_array_elements(p_data->'awards') loop
  if coalesce(award->>'person_email','')='' or award->>'person_email'<>lower(btrim(award->>'person_email'))
   or coalesce(award->>'person_name','')='' or coalesce(award->>'concept','')=''
   or not coalesce((award->>'amount')::numeric>0,false)
   or (award->>'amount')::numeric <> round((award->>'amount')::numeric,2)
   or coalesce(award->>'currency','') not in ('ARS','USD')
   or coalesce(award->>'source_key','') not in ('sistema-agendas:puntos','sistema-agendas:kpis-logrados','sistema-agendas:periodos','sistema-agendas:concentracion','sistema-agendas:kpis-50','reportes-cash')
   then raise exception 'Bono de cierre inválido';end if;
 end loop;
 if exists(select 1 from jsonb_array_elements(p_data->'awards') a group by a->>'person_email',a->>'source_key' having count(*)>1) then
  raise exception 'Bono duplicado en el cierre';end if;
 insert into agenda_bonus_closures(month_key,captured_at,basis,version,awards,reviews,evidence)
 values(p_month,(p_data->>'captured_at')::timestamptz,p_data->>'basis',(p_data->>'version')::integer,p_data->'awards',p_data->'reviews',p_data->'evidence') returning * into saved;
 return to_jsonb(saved)-'evidence';
end $$;
revoke all on function public.agenda_bonus_close(text,jsonb) from public,anon,authenticated;
grant execute on function public.agenda_bonus_close(text,jsonb) to service_role;

create function public.agenda_bonus_immutable() returns trigger language plpgsql set search_path=public,pg_temp as $$
begin raise exception 'El cierre mensual es inmutable; los ajustes se registran por separado';end $$;
create trigger agenda_bonus_immutable before update or delete on public.agenda_bonus_closures for each row execute function public.agenda_bonus_immutable();

create function public.commission_bonus_from_close() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare award jsonb;
begin
 if new.kind<>'bono' then return new;end if;
 perform pg_advisory_xact_lock(hashtextextended('commission-bonus:'||new.month_key||':'||new.person_email,0));
 if new.source_key in ('sistema-agendas:periodos','sistema-agendas:concentracion') and exists(
  select 1 from commission_movements where month_key=new.month_key and person_email=new.person_email and source_key='sistema-agendas'
 ) then raise exception 'El bono ya fue registrado como bono agrupado';end if;
 if new.month_key>='2026-11' and (new.source_key like 'sistema-agendas%' or new.source_key='reportes-cash') then
  select a into award from agenda_bonus_closures c cross join lateral jsonb_array_elements(c.awards) a
   where c.month_key=new.month_key and a->>'person_email'=new.person_email and a->>'source_key'=new.source_key;
  if award is null then raise exception 'No existe un bono pendiente en el cierre mensual';end if;
  if new.amount<>(award->>'amount')::numeric or new.currency<>award->>'currency' then raise exception 'El bono debe coincidir con el cierre mensual';end if;
  new.person_name:=award->>'person_name';new.concept:=award->>'concept';
 end if;
 return new;
end $$;
create trigger commission_bonus_from_close before insert on public.commission_movements for each row execute function public.commission_bonus_from_close();

create or replace function public.commission_movement_write(p_action text,p_actor text,p_data jsonb) returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare item commission_movements%rowtype;locked boolean;
begin
 p_actor:=lower(btrim(p_actor));
 if coalesce(p_actor,'') not in ('nadia.cavallini@gmail.com','matirandazzo@gmail.com') then raise exception 'Sólo Nadia o Mati administran liquidaciones';end if;
 if p_action='create' then
  if p_data->>'kind'='bono' then
   if coalesce(p_data->>'source_key','') like 'manual:%' then
    if p_actor not in ('nadia.cavallini@gmail.com','matirandazzo@gmail.com') then raise exception 'Sólo Administración carga bonos manuales';end if;
   elsif p_actor not in ('nadia.cavallini@gmail.com','matirandazzo@gmail.com') then raise exception 'Sólo Nadia o Mati aprueban bonos';end if;
  elsif p_actor not in ('nadia.cavallini@gmail.com','matirandazzo@gmail.com') then raise exception 'Sólo Administración carga retiros';end if;
  select * into item from commission_movements where request_key=(p_data->>'request_key')::uuid;
  if found then
   if item.person_email<>p_data->>'person_email' or item.month_key<>p_data->>'month_key' or item.amount<>(p_data->>'amount')::numeric or item.currency<>p_data->>'currency' or item.kind<>p_data->>'kind' or item.source_key is distinct from p_data->>'source_key' or item.exchange_rate<>(p_data->>'exchange_rate')::numeric then raise exception 'La clave corresponde a otra operación';end if;
   return to_jsonb(item);
  end if;
  select coalesce(s.locked,false) into locked from commission_month_snapshots s where s.month_key=p_data->>'month_key' for share;
  if locked then raise exception 'El mes está bloqueado';end if;
  insert into commission_movements(request_key,month_key,person_email,person_name,kind,amount,currency,exchange_rate,effective_date,concept,source_key,created_by)
  values((p_data->>'request_key')::uuid,p_data->>'month_key',p_data->>'person_email',p_data->>'person_name',p_data->>'kind',(p_data->>'amount')::numeric,p_data->>'currency',(p_data->>'exchange_rate')::numeric,(p_data->>'effective_date')::date,p_data->>'concept',p_data->>'source_key',p_actor) returning * into item;
 elsif p_action='void' then
  select * into item from commission_movements where id=(p_data->>'id')::uuid for update;
  if not found then raise exception 'Movimiento no encontrado';end if;
  if item.kind='bono' and p_actor not in ('nadia.cavallini@gmail.com','matirandazzo@gmail.com') and not (coalesce(item.source_key,'') like 'manual:%' and p_actor='nadia.cavallini@gmail.com') then raise exception 'Sólo Nadia o Mati anulan bonos';end if;
  if item.kind<>'bono' and p_actor not in ('nadia.cavallini@gmail.com','matirandazzo@gmail.com') then raise exception 'Sólo Administración anula retiros';end if;
  if length(btrim(coalesce(p_data->>'reason','')))<3 then raise exception 'Indicá el motivo de anulación';end if;
  if item.status='void' then return to_jsonb(item);end if;
  select coalesce(s.locked,false) into locked from commission_month_snapshots s where s.month_key=item.month_key for share;
  if locked then raise exception 'El mes está bloqueado';end if;
  update commission_movements set status='void',voided_by=p_actor,voided_at=now(),void_reason=p_data->>'reason' where id=item.id returning * into item;
 else raise exception 'Acción inválida';end if;
 insert into commission_movement_audit(movement_id,action,actor,snapshot) values(item.id,p_action,p_actor,to_jsonb(item));
 return to_jsonb(item);
end $$;

commit;
