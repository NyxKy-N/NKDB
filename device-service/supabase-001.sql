-- Optional alternative signaling backend, NOT used by the local SQLite server.
-- Apply only to a dedicated Supabase project. Do not grant clients provisioning rights.
begin;
create schema if not exists nkdb;
revoke all on schema nkdb from public, anon, authenticated;
create table if not exists nkdb.accounts(
  id uuid primary key default gen_random_uuid()
);
create table if not exists nkdb.identities(
  account uuid not null references nkdb.accounts on delete cascade,
  provider text not null check (provider in ('google','github')),
  subject text not null,
  primary key (provider,subject),unique(account,provider)
);
create table if not exists nkdb.devices(
  account uuid not null references nkdb.accounts on delete cascade,
  fingerprint text not null, pub text not null,
  trusted boolean not null default false,
  primary key(account,fingerprint)
);
create table if not exists nkdb.grants(
  session_id uuid primary key references auth.sessions(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  account uuid not null, fingerprint text not null,
  expires timestamptz not null,
  foreign key(account,fingerprint) references nkdb.devices on delete cascade
);
alter table nkdb.accounts enable row level security;
alter table nkdb.identities enable row level security;
alter table nkdb.devices enable row level security;
alter table nkdb.grants enable row level security;
revoke all on all tables in schema nkdb from public, anon, authenticated;

-- Only the trusted backend may issue short session grants after checking proof of possession.
create or replace function nkdb.may_signal(topic text) returns boolean
language sql stable security definer set search_path = '' as $$
 select exists(
   select 1 from nkdb.grants g
   join nkdb.devices d using(account,fingerprint)
   where g.owner_id=(select auth.uid())
     and g.session_id::text=((select auth.jwt())->>'session_id')
     and d.trusted and g.expires>now() and topic='nkdb:'||g.account::text
 )
$$;
revoke all on function nkdb.may_signal(text) from public, anon;
grant usage on schema nkdb to authenticated;
grant execute on function nkdb.may_signal(text) to authenticated;
alter table realtime.messages enable row level security;
drop policy if exists nkdb_read on realtime.messages;
drop policy if exists nkdb_send on realtime.messages;
create policy nkdb_read on realtime.messages for select to authenticated
 using (extension in ('presence','broadcast') and nkdb.may_signal((select realtime.topic())));
create policy nkdb_send on realtime.messages for insert to authenticated
 with check (extension in ('presence','broadcast') and nkdb.may_signal((select realtime.topic())));
commit;
