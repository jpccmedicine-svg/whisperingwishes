begin;
create schema ww_private;
revoke all on schema ww_private from public, anon, authenticated;
create table ww_private.realms (
 owner_hash text primary key,
 invite_hash text unique not null,
 rev bigint not null default 0,
 state jsonb,
 parent text,
 created_at timestamptz not null default now()
);
alter table ww_private.realms enable row level security;
insert into ww_private.realms(owner_hash,invite_hash) values
('8f2d44d141e5c26db02126fbdadd4ca08d8375f2bb334ea3b9b02c36516f348f','e4892c2780943425e48aab05b780546e097b3cb85d4133ff8a9feff3f6cf278e');
create function public.ww_realm(action text, credential text, payload jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 h text:=encode(sha256(convert_to(credential,'UTF8')),'hex');
 row_data ww_private.realms;
 doc jsonb;
 actor text;
 active_claim jsonb;
 t bigint:=floor(extract(epoch from now())*1000);
 seconds7 bigint:=604800000;
 owner_mode boolean:=action in ('owner','save');
begin
 if credential is null or length(credential)>64 or payload is null or octet_length(payload::text)>6000000 then raise exception 'invalid'; end if;
 select * into row_data from ww_private.realms where case when owner_mode then owner_hash=h else invite_hash=h end for update;
 if not found then return null; end if;
 doc:=row_data.state;
 if action is null then raise exception 'invalid'; end if;
 if action='create' then
  if (select count(*) from ww_private.realms where parent=h and created_at>now()-interval '1 day')>=30 then raise exception 'limit'; end if;
  if coalesce(payload->>'secret','') !~ '^[A-F0-9]{32}$' or coalesce(payload->>'code','') !~ '^WW-[A-F0-9]{20}$' then raise exception 'invalid'; end if;
  if payload->>'code' is distinct from 'WW-'||upper(left(encode(sha256(convert_to('invite:'||(payload->>'secret'),'UTF8')),'hex'),20)) then raise exception 'invalid'; end if;
  doc:=jsonb_build_object('schemaVersion',3,'realms',jsonb_build_array(jsonb_build_object('id','realm_jp','slug','jp','displayName',left(coalesce(nullif(trim(payload->>'name'),''),'Viajero'),40),'heroId','mishi','createdAt',t,'inviteCode',payload->>'code')),'wishes','[]'::jsonb,'alerts','[]'::jsonb,'favors','[]'::jsonb,'claims','[]'::jsonb);
  insert into ww_private.realms(owner_hash,invite_hash,parent,state) values
  (encode(sha256(convert_to(payload->>'secret','UTF8')),'hex'),encode(sha256(convert_to(payload->>'code','UTF8')),'hex'),h,doc);
  return 'true';
 elsif action='save' then
  if (payload->>'rev')::bigint is distinct from row_data.rev then raise exception 'stale'; end if;
  doc:=payload->'state';
  if jsonb_typeof(doc->'wishes') is distinct from 'array' or jsonb_typeof(doc->'claims') is distinct from 'array' or jsonb_array_length(doc->'realms') is distinct from 1 then raise exception 'invalid'; end if;
 elsif action in ('claim','rectify','extend','visit') then
  if doc is null then return jsonb_build_object('rev',0,'state',null); end if;
  if coalesce(payload->>'visitor','') !~ '^[A-F0-9]{32}$' then raise exception 'invalid'; end if;
  actor:='guest_'||encode(sha256(convert_to((payload->>'visitor')||h,'UTF8')),'hex');
  if action<>'visit' then
   if (payload->>'rev')::bigint is distinct from row_data.rev then raise exception 'stale'; end if;
   if action='claim' then
    if not exists(select 1 from jsonb_array_elements(doc->'wishes') w where w->>'id'=payload->>'id' and w->>'status'<>'owned') then raise exception 'invalid'; end if;
    if exists(select 1 from jsonb_array_elements(doc->'claims') c where c->>'wishId'=payload->>'id' and c->>'status'='active' and (c->>'dueAt')::bigint>t) then raise exception 'taken'; end if;
    active_claim:=jsonb_build_object('id',gen_random_uuid(),'realmId',doc#>>'{realms,0,id}','wishId',payload->>'id','claimerRealmId',actor,'revealIdentity',coalesce(length(payload->>'name'),0)>0,'claimerName',left(payload->>'name',40),'createdAt',t,'dueAt',t+seconds7,'status','active','extensionUsed',false);
    doc:=jsonb_set(doc,'{alerts}',(doc->'alerts')||jsonb_build_array(jsonb_build_object('id',gen_random_uuid(),'kind','claimed','realmId',doc#>>'{realms,0,id}','wishId',payload->>'id','message','Un aliado ha reservado una misión.','read',false,'createdAt',t)));
    doc:=jsonb_set(doc,'{claims}',(doc->'claims')||jsonb_build_array(active_claim));
   else
    select c into active_claim from jsonb_array_elements(doc->'claims') c where c->>'id'=payload->>'id' and c->>'claimerRealmId'=actor and c->>'status'='active' and (c->>'dueAt')::bigint>t;
    if active_claim is null then raise exception 'forbidden'; end if;
    if action='extend' and (active_claim->>'extensionUsed')::boolean then raise exception 'already_extended'; end if;
    active_claim:=active_claim||case when action='extend' then jsonb_build_object('extensionUsed',true,'dueAt',(active_claim->>'dueAt')::bigint+seconds7) else jsonb_build_object('status','rectified','resolvedAt',t) end;
    doc:=jsonb_set(doc,'{claims}',(select jsonb_agg(case when c->>'id'=payload->>'id' then active_claim else c end) from jsonb_array_elements(doc->'claims') c));
   end if;
  end if;
 elsif action<>'owner' then raise exception 'invalid';
 end if;
 if action in ('save','claim','rectify','extend') then
  update ww_private.realms set state=doc,rev=rev+1 where owner_hash=row_data.owner_hash returning rev into row_data.rev;
 end if;
 if not owner_mode then
  doc:=jsonb_build_object('schemaVersion',3,'realms',doc->'realms','wishes',doc->'wishes','alerts',coalesce((select jsonb_agg(a||jsonb_build_object('realmId','realm_demo-aliado')) from jsonb_array_elements(doc->'alerts') a where a->>'realmId'=actor),'[]'::jsonb),
   'favors',coalesce((select jsonb_agg(fa||jsonb_build_object('giverRealmId',case when fa->>'giverRealmId'=actor then 'realm_demo-aliado' else 'other' end)) from jsonb_array_elements(doc->'favors') fa),'[]'::jsonb),'claims',
   coalesce((select jsonb_agg(case when c->>'claimerRealmId'=actor then (c-'privateReminderEmail')||jsonb_build_object('claimerRealmId','realm_demo-aliado') else jsonb_build_object('id',c->>'id','wishId',c->>'wishId','status','active','dueAt',c->'dueAt','claimerRealmId','other') end) from jsonb_array_elements(doc->'claims') c where c->>'claimerRealmId'=actor or c->>'status'='active'),'[]'::jsonb));
 end if;
 return jsonb_build_object('state',doc,'rev',row_data.rev);
end;$$;
revoke all on function public.ww_realm(text,text,jsonb) from public;
grant execute on function public.ww_realm(text,text,jsonb) to anon,authenticated;
commit;
