begin;
create schema if not exists nkdb_control;
revoke all on schema nkdb_control from public, anon, authenticated;
create table if not exists nkdb_control.devices (
 owner uuid references auth.users on delete cascade, id text, pub text not null,
 name text not null, os text not null, status text not null check(status in ('trusted','pending','revoked')),
 created bigint not null, approved bigint, seen bigint default 0,
 pairing text, expires bigint, primary key(owner,id)
);
create table if not exists nkdb_control.requests (
 owner uuid references auth.users on delete cascade, nonce uuid, until_ms bigint not null,
 primary key(owner,nonce)
);
create index if not exists nkdb_exp on nkdb_control.requests(until_ms);
create table if not exists nkdb_control.mail (
 owner uuid references auth.users on delete cascade, sender text, recipient text,
 payload jsonb not null, until_ms bigint not null, primary key(owner,sender,recipient)
);
create index if not exists nkdb_mail_exp on nkdb_control.mail(until_ms);
create table if not exists nkdb_control.network (
 owner uuid primary key references auth.users on delete cascade, secret text not null
);
alter table nkdb_control.devices enable row level security;
alter table nkdb_control.requests enable row level security;
alter table nkdb_control.mail enable row level security;
alter table nkdb_control.network enable row level security;
revoke all on all tables in schema nkdb_control from public,anon,authenticated;

create or replace function public.nkdb_device_v2(p_owner uuid,p_device text,p_body jsonb)
returns jsonb language plpgsql security definer set search_path = pg_catalog,nkdb_control as $$
declare
 op text:=p_body->>'op'; dest text:=p_body->>'target'; ts bigint:=floor(extract(epoch from clock_timestamp())*1000);
 state text; items jsonb; msgs jsonb:='[]'; lan_key text; first_device boolean;
begin
 perform pg_advisory_xact_lock(hashtextextended(p_owner::text,0));
 if not exists(select 1 from auth.sessions where user_id=p_owner and id=(p_body->>'sid')::uuid) then return '{"error":401}'; end if;
 delete from requests where until_ms<ts;
 delete from mail where until_ms<ts;
 if (select count(*) from requests where owner=p_owner)>360 then return '{"error":429}'; end if;
 insert into requests values(p_owner,(p_body->>'nonce')::uuid,ts+180000) on conflict do nothing;
 if not found then return '{"error":409}'; end if;
 select status into state from devices where owner=p_owner and id=p_device;
 if state is null and op='poll' then
   if (select count(*) from devices where owner=p_owner)>=64 then return '{"error":429}'; end if;
   first_device:=not exists(select 1 from devices where owner=p_owner);
   state:=case when first_device then 'trusted' else 'pending' end;
   insert into devices(owner,id,pub,name,os,status,created,approved)
     values(p_owner,p_device,p_body->>'pub',coalesce(p_body->>'name','NKDB'),coalesce(p_body->>'os',''),state,ts,case when first_device then ts end);
 end if;
 if state is null or state='revoked' then return '{"error":403}'; end if;
 if op='poll' then
   if state='trusted' and (p_body->>'active')::boolean then
     update devices set seen=ts where owner=p_owner and id=p_device;
     with inbox as (delete from mail where owner=p_owner and recipient=p_device returning payload,sender)
       select coalesce(jsonb_agg(payload),'[]') into msgs from inbox join devices on owner=p_owner and id=sender and status='trusted';
     if (p_body->>'lan')::boolean then
       insert into network values(p_owner,p_body->>'secret') on conflict do nothing;
       select secret into lan_key from network where owner=p_owner;
     end if;
   end if;
   select jsonb_agg(to_jsonb(d)-'owner'-'pairing'-'expires' order by created,id) into items
     from devices d where owner=p_owner and (state='trusted' or id=p_device);
   return jsonb_build_object('devices',items,'signals',msgs,'now',ts,'lan',lan_key);
 elsif op='pair' and state='pending' then
   update devices set pairing=p_body->>'digest',expires=ts+120000 where owner=p_owner and id=p_device;
 elsif state<>'trusted' then return '{"error":403}';
 elsif op='scan' then
   select jsonb_build_object('id',id,'name',name,'os',os) into items from devices
     where owner=p_owner and status='pending' and expires>ts and pairing=p_body->>'digest';
   return coalesce(items,'{"error":409}');
 elsif op='rename' then
   update devices set name=p_body->>'name' where owner=p_owner and id=p_device;
 elsif op='erase' then
   delete from auth.users where id=p_owner;
 elsif dest is null or dest=p_device then return '{"error":403}';
 elsif op in ('approve','confirmPair') then
   update devices set status='trusted',approved=ts,pairing=null,expires=null
     where owner=p_owner and id=dest and status='pending' and (op='approve' or (expires>ts and pairing=p_body->>'digest'));
   if not found then return '{"error":409}'; end if;
 elsif op='revoke' then
   update devices set status='revoked',pairing=null,expires=null,seen=0 where owner=p_owner and id=dest;
   if not found then return '{"error":409}'; end if;
   delete from mail where owner=p_owner and (sender=dest or recipient=dest);
   delete from network where owner=p_owner;
 elsif op='signal' and exists(select 1 from devices where owner=p_owner and id=dest and status='trusted') then
   insert into mail values(p_owner,p_device,dest,jsonb_build_object('from',p_device,'to',dest,'account',p_owner,
     'type',p_body->>'type','sdp',p_body->>'sdp','session',p_body->>'session','proof',p_body->>'proof'),ts+60000)
   on conflict(owner,sender,recipient) do update set payload=excluded.payload,until_ms=excluded.until_ms;
 else return '{"error":403}';
 end if;
 return '{}';
end $$;
revoke all on function public.nkdb_device_v2(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.nkdb_device_v2(uuid,text,jsonb) to service_role;
commit;
