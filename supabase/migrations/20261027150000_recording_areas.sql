begin;
-- Keep each upstream copy independent: deleting CSM must not erase a lead recording.
create table public.recording_area_sources (
 origin text not null check (origin in ('leads','csm','ghl')),
 ghlid text not null,
 source_field text not null,
 area text not null check (area in ('closers','csm')),
 name text,
 recordings text not null,
 closer text,
 call_date text,
 primary key (origin,ghlid,source_field)
);
alter table public.recording_area_sources enable row level security;
revoke all on public.recording_area_sources from public,anon,authenticated;
grant select on public.recording_area_sources to service_role;

-- Leads store {value,label,type}; CSM stores scalar field values.
create function public.recording_field_value(fields jsonb, key text) returns text
language sql immutable set search_path=public,pg_temp as $$
 select case when jsonb_typeof(fields->key)='object' then fields->key->>'value' else fields->>key end;
$$;
create function public.recording_fields(fields jsonb)
returns table(source_field text,area text,name text,recordings text,closer text,call_date text)
language sql immutable set search_path=public,pg_temp as $$
 select f.label,f.area,
 coalesce(recording_field_value(fields,'full_name'),recording_field_value(fields,'Nombre')),
 recording_field_value(fields,f.label),
 case when f.area='closers' then recording_field_value(fields,'Closer') end,
 recording_field_value(fields,f.date_field)
 from (values
 ('Grabacion de llamadas','closers','Fecha de llamada'),
 ('Grabacion Diagnostico','csm','F. diagnostico'),
 ('Grabacion Onboarding','csm','F. Onboarding'),
 ('Grabacion onboarding','csm','F. Onboarding'),
 ('Grabaciones actividades','csm',null)
 ) f(label,area,date_field)
 where coalesce(recording_field_value(fields,f.label),'') ~* 'https?://';
$$;
create function public.sync_recording_areas() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare source_origin text := TG_ARGV[0];
begin
 if TG_OP in ('DELETE','UPDATE') then
  delete from recording_area_sources where origin=source_origin and ghlid=old.ghlid;
 end if;
 if TG_OP <> 'DELETE' then
  insert into recording_area_sources(origin,ghlid,source_field,area,name,recordings,closer,call_date)
  select source_origin,new.ghlid,f.* from recording_fields(new.fields) f;
  return new;
 end if;
 return old;
end;$$;
revoke all on function public.recording_field_value(jsonb,text),public.recording_fields(jsonb),public.sync_recording_areas() from public,anon,authenticated;
create trigger sync_recording_areas after insert or update of fields,ghlid or delete on public.leads_ghl_contacts
for each row execute function public.sync_recording_areas('leads');
create trigger sync_recording_areas after insert or update of fields,ghlid or delete on public.csm_ghl_contacts
for each row execute function public.sync_recording_areas('csm');
insert into recording_area_sources(origin,ghlid,source_field,area,name,recordings,closer,call_date)
select 'leads',c.ghlid,f.* from leads_ghl_contacts c cross join lateral recording_fields(c.fields) f;
insert into recording_area_sources(origin,ghlid,source_field,area,name,recordings,closer,call_date)
select 'csm',c.ghlid,f.* from csm_ghl_contacts c cross join lateral recording_fields(c.fields) f;
-- Preserve the complete GHL import, including contacts absent from both archives.
-- Existing compact sources already contain only the commercial recording field.
insert into recording_area_sources(origin,ghlid,source_field,area,name,recordings,closer,call_date)
select 'ghl',ghlid,'Grabacion de llamadas','closers',name,recordings,closer,call_date
from recording_sources where recordings ~* 'https?://';
commit;
