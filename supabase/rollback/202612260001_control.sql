-- Disable the bridge without deleting device approvals or user data.
begin;
revoke all on function public.nkdb_device_v2(uuid,text,jsonb) from public,anon,authenticated,service_role;
commit;
