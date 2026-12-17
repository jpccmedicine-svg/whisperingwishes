begin;
alter table ww_private.realms add column changed_at timestamptz;
create function ww_private.stable_invite() returns trigger language plpgsql set search_path='' as $$
begin
 if new.state is not null and encode(sha256(convert_to(coalesce(new.state#>>'{realms,0,inviteCode}',''),'UTF8')),'hex')<>new.invite_hash then raise exception 'invalid_invite'; end if;
 return new;
end;$$;
create trigger protect_invite before update of state on ww_private.realms for each row execute function ww_private.stable_invite();
create table ww_private.requests (
 ref uuid primary key default gen_random_uuid(),
 realm text not null references ww_private.realms(invite_hash),
 ticket text unique not null,
 requested timestamptz not null default now(),
 expires timestamptz not null default now()+interval '48 hours',
 status text not null default 'pending'
);
alter table ww_private.requests enable row level security;
revoke all on ww_private.requests from public,anon,authenticated;
create function public.ww_keys(action text,credential text,payload jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 h text:=encode(sha256(convert_to(credential,'UTF8')),'hex');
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
 update ww_private.realms set owner_hash=new_hash,changed_at=now(),rev=rev+1 where invite_hash=r.invite_hash;
 update ww_private.requests set status='closed' where realm=r.invite_hash and status in ('pending','approved');
 return jsonb_build_object('ok',true);
end;$$;
revoke all on function public.ww_keys(text,text,jsonb) from public;
grant execute on function public.ww_keys(text,text,jsonb) to anon,authenticated;
commit;

