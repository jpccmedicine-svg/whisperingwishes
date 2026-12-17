begin;
create table ww_private.sessions(
 token text primary key,
 account text not null,
 expires timestamptz not null default now()+interval '12 hours'
);
alter table ww_private.sessions enable row level security;
create table ww_private.links(
 viewer text references ww_private.realms(invite_hash),
 target text references ww_private.realms(invite_hash),
 status text not null default 'pending',
 primary key(viewer,target)
);
alter table ww_private.links enable row level security;
revoke all on ww_private.links,ww_private.sessions from public,anon,authenticated;
alter table ww_private.realms add column listed boolean not null default false;
create function ww_private.hashkey(k text) returns text language sql immutable strict set search_path='' as $$
 select encode(sha256(convert_to(k,'UTF8')),'hex')
$$;
create function ww_private.session_hash(k text) returns text language sql stable strict set search_path='' as $$
 select case when left(k,2)='S-' then
 (select account from ww_private.sessions where token=ww_private.hashkey(k) and expires>now())
 else ww_private.hashkey(k) end
$$;
create function ww_private.slug(k text) returns text language sql immutable strict set search_path='' as $$
 select case when k='e4892c2780943425e48aab05b780546e097b3cb85d4133ff8a9feff3f6cf278e' then 'jp' else 'r-'||left(k,10) end
$$;
create function public.ww_hub(action text,credential text,payload jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 me ww_private.realms;
 dest text;
 slot int;
 data jsonb;
 rows_out jsonb;
begin
 if credential is null or length(credential)>64 or action is null or payload is null or octet_length(payload::text)>330000 then return null; end if;
 if action='logout' then
  delete from ww_private.sessions where token=ww_private.hashkey(credential);
  return 'true';
 end if;
 select * into me from ww_private.realms where owner_hash=ww_private.session_hash(credential) for update;
 if not found then return null; end if;
 if action='session' then
  if left(credential,2)='S-' or coalesce(payload->>'token','') !~ '^S-[A-F0-9]{32}$' then return null; end if;
  delete from ww_private.sessions where expires<now();
  insert into ww_private.sessions(token,account) values(ww_private.hashkey(payload->>'token'),me.owner_hash);
  return 'true';
 elsif action='media' then
  select (pos-1)::integer,w into slot,data from jsonb_array_elements(me.state->'wishes') with ordinality as a(w,pos) where w->>'id'=payload->>'id';
  if not found then raise exception 'missing'; end if;
  if payload?'imagePath' then
   if payload->>'imagePath' is not null and (length(payload->>'imagePath')>280000 or payload->>'imagePath' !~ '^data:image/(webp|jpeg);base64,[A-Za-z0-9+/=]+$') then raise exception 'invalid_image'; end if;
   data:=data||jsonb_build_object('imagePath',payload->'imagePath');
  end if;
  if payload?'url' then
   if payload->>'url' is not null and (length(payload->>'url')>2048 or payload->>'url' !~ '^https?://[^[:space:]]+$') then raise exception 'invalid_link'; end if;
   data:=data||jsonb_build_object('url',payload->'url');
  end if;
  me.state:=jsonb_set(me.state,array['wishes',slot::text],data);
  if octet_length(me.state::text)>5950000 then raise exception 'full_realm'; end if;
  update ww_private.realms set state=me.state,rev=rev+1 where invite_hash=me.invite_hash returning rev into me.rev;
  return jsonb_build_object('state',me.state,'rev',me.rev);
 elsif action='visibility' then
  me.listed:=coalesce((payload->>'listed')::boolean,false);
  update ww_private.realms set listed=me.listed where invite_hash=me.invite_hash;
 elsif action='remember' then
  dest:=ww_private.hashkey(payload->>'code');
  if dest=me.invite_hash or not exists(select 1 from ww_private.realms where invite_hash=dest) then return null; end if;
  insert into ww_private.links values(me.invite_hash,dest,'allowed') on conflict(viewer,target) do update set status='allowed';
 elsif action in ('ask','allow','decline') then
  select r.invite_hash into dest from ww_private.realms r where ww_private.slug(r.invite_hash)=payload->>'id' and r.invite_hash<>me.invite_hash and
   (r.listed or r.parent=me.invite_hash or me.parent=r.invite_hash or exists(select 1 from ww_private.links where viewer=r.invite_hash and target=me.invite_hash));
  if not found then return null; end if;
  if action='ask' then
   insert into ww_private.links values(me.invite_hash,dest,'pending') on conflict do nothing;
  else
   update ww_private.links set status=case when action='allow' then 'allowed' else 'denied' end where viewer=dest and target=me.invite_hash and status='pending';
  end if;
 elsif action<>'list' then return null;
 end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',ww_private.slug(r.invite_hash),'name',left(coalesce(r.state#>>'{realms,0,displayName}','JP'),40),
 'invited',coalesce(r.parent=me.invite_hash,false),'parent',coalesce(me.parent=r.invite_hash,false),
 'incoming',coalesce(i.status='pending',false),'access',l.status,
 'code',case when l.status='allowed' then r.state#>>'{realms,0,inviteCode}' end) order by r.created_at desc),'[]'::jsonb) into rows_out
 from ww_private.realms r left join ww_private.links l on l.viewer=me.invite_hash and l.target=r.invite_hash
 left join ww_private.links i on i.viewer=r.invite_hash and i.target=me.invite_hash
 where r.invite_hash<>me.invite_hash and (r.listed or r.parent=me.invite_hash or me.parent=r.invite_hash or l.status is not null or i.status='pending');
 return jsonb_build_object('listed',me.listed,'realms',rows_out);
end;$$;
revoke all on function public.ww_hub(text,text,jsonb) from public;
grant execute on function public.ww_hub(text,text,jsonb) to anon,authenticated;
create or replace function public.ww_realm(action text, credential text, payload jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 h text:=case when action in ('save','owner') then ww_private.session_hash(credential) else ww_private.hashkey(credential) end;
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
create or replace function public.ww_keys(action text,credential text,payload jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 h text:=case when action in ('info','rotate','approve','reject') then ww_private.session_hash(credential) else ww_private.hashkey(credential) end;
 admin_id constant text:='e4892c2780943425e48aab05b780546e097b3cb85d4133ff8a9feff3f6cf278e';
 r ww_private.realms;
 req ww_private.requests;
 new_hash text;
 target text;
begin
 if action is null or credential is null or length(credential)>64 or payload is null or octet_length(payload::text)>1000 then return null; end if;
 if action='request' then
  select * into r from ww_private.realms where invite_hash=h for update;
  if not found or h=admin_id or coalesce(payload->>'token','') !~ '^REC-[A-F0-9]{32}$' then return null; end if;
  delete from ww_private.requests where expires<now()-interval '2 days';
  if (select count(*) from ww_private.requests where realm=h and requested>now()-interval '24 hours')>=5 then return jsonb_build_object('error','limit'); end if;
  insert into ww_private.requests(realm,ticket) values(h,encode(sha256(convert_to(payload->>'token','UTF8')),'hex')) returning * into req;
  return jsonb_build_object('ref',req.ref,'expires',req.expires);
 elsif action in ('status','redeem') then
  select realm into target from ww_private.requests where ticket=h;
  if not found or target=admin_id then return null; end if;
  select * into r from ww_private.realms where invite_hash=target for update;
  select * into req from ww_private.requests where ticket=h and expires>now() for update;
  if not found then return null; end if;
  if action='status' then return jsonb_build_object('ref',req.ref,'status',req.status,'expires',req.expires); end if;
  if req.status<>'approved' then return null; end if;
 elsif action in ('info','rotate','approve','reject') then
  select * into r from ww_private.realms where owner_hash=h for update;
  if not found then return null; end if;
  if action='info' then
   return jsonb_build_object('available',r.changed_at+interval '30 days','admin',r.invite_hash=admin_id,
    'requests',case when r.invite_hash=admin_id then
      (select coalesce(jsonb_agg(jsonb_build_object('ref',q.ref,'suffix',right(b.state#>>'{realms,0,inviteCode}',6),'name',left(b.state#>>'{realms,0,displayName}',40),'requested',q.requested,'expires',q.expires) order by q.requested),'[]'::jsonb)
       from ww_private.requests q join ww_private.realms b on q.realm=b.invite_hash where q.status='pending' and q.expires>now()) end);
  elsif action in ('approve','reject') then
   if r.invite_hash<>admin_id then return null; end if;
   update ww_private.requests set status=case when action='approve' then 'approved' else 'rejected' end,
    expires=least(expires,now()+interval '24 hours')
    where ref::text=payload->>'ref' and realm<>admin_id and status='pending' and expires>now();
   return to_jsonb(found);
  elsif r.changed_at>now()-interval '30 days' then return jsonb_build_object('error','cooldown'); end if;
 else return null;
 end if;
 if action not in ('rotate','redeem') or coalesce(payload->>'next','') !~ '^[A-F0-9]{32}$' then return null; end if;
 if encode(sha256(convert_to(coalesce(r.state#>>'{realms,0,inviteCode}',''),'UTF8')),'hex')<>r.invite_hash then return null; end if;
 new_hash:=encode(sha256(convert_to(payload->>'next','UTF8')),'hex');
 if new_hash=r.owner_hash then return null; end if;
 delete from ww_private.sessions where account=r.owner_hash;
 update ww_private.realms set owner_hash=new_hash,changed_at=now(),rev=rev+1 where invite_hash=r.invite_hash;
 update ww_private.requests set status='closed' where realm=r.invite_hash and status in ('pending','approved');
 return jsonb_build_object('ok',true);
end;$$;
commit;
