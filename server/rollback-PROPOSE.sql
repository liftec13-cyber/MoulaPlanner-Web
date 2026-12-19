-- PROPOSED ONLY. Stop web writes and back up the registry before rollback.
begin;
drop function public.mpd_web_snapshot_v1(text,text,uuid,text,text,integer);
drop function public.mpd_web_bootstrap_v1(uuid);
drop function public.mpd_web_session_v1();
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
drop function mp_private.web_staff_active_v1(uuid);
CREATE OR REPLACE FUNCTION mp_private.registration_identity_v1(profile_ jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a jsonb;g text:='1549887981014360166';uid uuid;did text;k_ text;
begin
 foreach k_ in array array['sourceId','guid','realm']loop if jsonb_typeof(profile_->k_)is distinct from'string'then raise exception 'INVALID_PROFILE';end if;end loop;
 a:=mp_private.discord_account_v1();uid:=(a->>'user_id')::uuid;did:=a->>'discord_user_id';
 if jsonb_typeof(profile_)is distinct from'object'or not(profile_?&array['sourceId','guid','realm'])or(profile_-array['sourceId','guid','realm'])<>'{}'::jsonb or length(profile_->>'sourceId')not between 1 and 128 or length(profile_->>'guid')not between 1 and 128 or length(profile_->>'realm')not between 1 and 128 or profile_->>'guid'!~'^Player-[A-Za-z0-9-]+$'then raise exception 'INVALID_PROFILE' using errcode='22023';end if;
 if not exists(select 1 from public.discord_members where guild_id=g and discord_user_id=did and status='active')or not exists(select 1 from public.sync_state where guild_id=g and last_success_at>now()-interval '15 minutes')then raise exception 'GUILD_MEMBERSHIP_REQUIRED'using errcode='42501';end if;
 if not exists(select 1 from public.character_links l join public.wow_characters c on c.guild_id=l.guild_id and c.id=l.character_id where l.guild_id=g and l.discord_user_id=did and l.status='active'and c.wow_guid=profile_->>'guid'and lower(c.realm)=lower(profile_->>'realm'))then raise exception 'PERSONAL_LINK_REQUIRED'using errcode='42501';end if;
 return jsonb_build_object('userId',uid,'discordId',did,'guildId',g);
end$function$
;

drop table mp_private.web_client_profiles_v1;
commit;
