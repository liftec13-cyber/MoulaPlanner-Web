CREATE OR REPLACE FUNCTION mp_private.settings_staff_record_active_v1(actor_ uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select not exists(select 1 from mp_private.settings_staff_enrollments_v1 where user_id=actor_ and guild_id='1549887981014360166')or exists(
 select 1 from mp_private.settings_staff_enrollments_v1 r join mp_private.settings_staff_policy_v1 p using(guild_id)
 join auth.sessions s on s.id=r.session_id and s.user_id=r.user_id join auth.users u on u.id=r.user_id
 where r.guild_id='1549887981014360166'and r.user_id=actor_ and r.state='ACTIVE'and p.enabled
 and mp_private.staff_discord_listed_v1(r.discord_id)
 and(s.not_after is null or s.not_after>now())and(u.banned_until is null or u.banned_until<=now())
 and(select count(*)from auth.identities i where i.user_id=r.user_id and i.provider='discord')=1
 and exists(select 1 from auth.identities i where i.user_id=r.user_id and i.provider='discord'and i.provider_id=r.discord_id and i.identity_data->>'sub'=r.discord_id)
 and exists(select 1 from public.discord_members m where m.guild_id=r.guild_id and m.discord_user_id=r.discord_id and m.status='active'and not m.departure_pending and m.left_at is null)
 and exists(select 1 from public.sync_state x where x.guild_id=r.guild_id and x.last_success_at>now()-interval '15 minutes'));
$function$
;