-- PROPOSED ONLY. Requires a separate production GO. No data backfill.
-- Adds a browser identity bound to the existing Discord session and staff rights.
begin;
do $guard$begin
 if md5(pg_get_functiondef('mp_private.registration_identity_v1(jsonb)'::regprocedure))<>'21033630cea6a617da2cc534dad8b543' then raise exception 'IDENTITY_SOURCE_CHANGED_REVIEW_REQUIRED';end if;
 if md5(replace(pg_get_functiondef('mp_private.settings_staff_record_active_v1(uuid)'::regprocedure),chr(13),''))<>'f3bce7ece951b395939cd6e0b54fa0b7' then raise exception 'STAFF_RECORD_SOURCE_CHANGED_REVIEW_REQUIRED';end if;
end$guard$;
create table mp_private.web_client_profiles_v1(
 guild_id text not null check(guild_id='1549887981014360166'),user_id uuid not null,device_id uuid not null,
 source_id text not null unique,profile jsonb not null,session_id uuid not null,
 expires_at timestamptz not null,last_seen_at timestamptz not null default now(),
 primary key(guild_id,user_id,device_id),check(profile->>'sourceId'=source_id)
);
alter table mp_private.web_client_profiles_v1 enable row level security;
revoke all on mp_private.web_client_profiles_v1 from public,anon,authenticated,service_role;
-- Independent verification avoids changing the native staff session/profile.
create function mp_private.web_staff_active_v1(actor_ uuid)returns boolean
language sql stable security definer set search_path='' as $f$
 select actor_=auth.uid()and exists(
 select 1 from mp_private.staff_accounts a join auth.sessions s on s.user_id=a.user_id and s.id=(auth.jwt()->>'session_id')::uuid
 join auth.users u on u.id=a.user_id join auth.identities i on i.user_id=a.user_id and i.provider='discord'
 where a.guild_id='1549887981014360166'and a.user_id=actor_ and a.active and a.verified_at is not null
 and(s.not_after is null or s.not_after>now())and(u.banned_until is null or u.banned_until<=now())
 and(select count(*)from auth.identities x where x.user_id=actor_ and x.provider='discord')=1
 and i.provider_id=i.identity_data->>'sub'
 and exists(select 1 from public.discord_members m where m.guild_id=a.guild_id and m.discord_user_id=i.provider_id and m.status='active'and not m.departure_pending and m.left_at is null)
 and exists(select 1 from public.sync_state x where x.guild_id=a.guild_id and x.last_success_at>now()-interval '15 minutes')
 and(not exists(select 1 from mp_private.settings_staff_enrollments_v1 r where r.guild_id=a.guild_id and r.user_id=actor_)
 or exists(select 1 from mp_private.settings_staff_enrollments_v1 r join mp_private.settings_staff_policy_v1 p using(guild_id)where r.guild_id=a.guild_id and r.user_id=actor_ and r.state='ACTIVE'and r.discord_id=i.provider_id and p.enabled and mp_private.staff_discord_listed_v1(r.discord_id))));
$f$;
revoke all on function mp_private.web_staff_active_v1(uuid) from public,anon,authenticated,service_role;
create function public.mpd_web_session_v1()returns jsonb language plpgsql security definer set search_path='' as $f$
declare a jsonb;u uuid;rights_ jsonb;g constant text:='1549887981014360166';
begin
 a:=mp_private.discord_account_v1();u:=(a->>'user_id')::uuid;
 -- First enrollment uses the existing allowlist process. Existing native
 -- enrollments, profiles and sessions are never refreshed by a web login.
 if not exists(select 1 from mp_private.staff_accounts where guild_id=g and user_id=u)then perform public.mpd_staff_session_v1();end if;
 if not mp_private.web_staff_active_v1(u)then return jsonb_build_object('schema',1,'role','MEMBER','permissions','[]'::jsonb,'policyRevision','0');end if;
 select coalesce(jsonb_agg(permission order by permission),'[]'::jsonb)into rights_ from mp_private.staff_permissions where guild_id=g and user_id=u;
 return jsonb_build_object('schema',1,'role',case when jsonb_array_length(rights_)>0 then'STAFF'else'MEMBER'end,'permissions',rights_,'policyRevision',coalesce((select revision::text from mp_private.settings_staff_policy_v1 where guild_id=g),'0'));
end$f$;
revoke all on function public.mpd_web_session_v1() from public,anon,service_role;
grant execute on function public.mpd_web_session_v1() to authenticated;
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
 and exists(select 1 from public.sync_state x where x.guild_id=r.guild_id and x.last_success_at>now()-interval '15 minutes')) or (
 actor_=auth.uid()and mp_private.web_staff_active_v1(actor_)and exists(select 1 from mp_private.web_client_profiles_v1 w where w.guild_id='1549887981014360166'and w.user_id=actor_ and w.session_id=(auth.jwt()->>'session_id')::uuid and w.expires_at>now()));
$function$;
create function public.mpd_web_bootstrap_v1(device_ uuid) returns jsonb
language plpgsql security definer set search_path='' as $f$
declare a jsonb;rights_ jsonb;u uuid;did text;s uuid;row_ mp_private.web_client_profiles_v1;until_ timestamptz;profile_ jsonb;source_ text;g constant text:='1549887981014360166';
begin
 if device_ is null then raise exception 'INVALID_DEVICE'using errcode='22023';end if;
 a:=mp_private.discord_account_v1();u:=(a->>'user_id')::uuid;did:=a->>'discord_user_id';
 rights_:=public.mpd_web_session_v1();
 if rights_->>'role'<>'STAFF'or not exists(select 1 from mp_private.staff_permissions where guild_id=g and user_id=u and permission='events.read')or not mp_private.web_staff_active_v1(u)then raise exception 'STAFF_REQUIRED'using errcode='42501';end if;
 s:=(auth.jwt()->>'session_id')::uuid;
 if s is null or not exists(select 1 from auth.sessions where id=s and user_id=u and(not_after is null or not_after>now()))then raise exception 'SESSION_REQUIRED'using errcode='42501';end if;
 if not exists(select 1 from public.discord_members where guild_id=g and discord_user_id=did and status='active'and not departure_pending and left_at is null)or not exists(select 1 from public.sync_state where guild_id=g and last_success_at>now()-interval '15 minutes')then raise exception 'GUILD_MEMBERSHIP_REQUIRED'using errcode='42501';end if;
 perform pg_advisory_xact_lock(hashtextextended(g||u::text,621));
 select *into row_ from mp_private.web_client_profiles_v1 where guild_id=g and user_id=u and device_id=device_ for update;
 if not found and(select count(*)from mp_private.web_client_profiles_v1 where guild_id=g and user_id=u)>=16 then raise exception 'WEB_DEVICE_LIMIT'using errcode='54000';end if;
 source_:=coalesce(row_.source_id,'WEB-'||gen_random_uuid()::text);
 profile_:=jsonb_build_object('sourceId',source_,'guid','Player-Web-'||u::text,'realm','Discord');
 until_:=least(now()+interval '15 minutes',to_timestamp((auth.jwt()->>'exp')::double precision));
 if until_ is null or until_<=now()then raise exception 'SESSION_EXPIRED'using errcode='42501';end if;
 insert into mp_private.web_client_profiles_v1(guild_id,user_id,device_id,source_id,profile,session_id,expires_at,last_seen_at)
 values(g,u,device_,source_,profile_,s,until_,clock_timestamp())on conflict(guild_id,user_id,device_id)do update set session_id=excluded.session_id,profile=excluded.profile,expires_at=excluded.expires_at,last_seen_at=excluded.last_seen_at;
 return jsonb_build_object('schema',1,'profile',profile_,'expiresAt',to_char(until_ at time zone'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'),'configRevision',(select config_revision::text from mp_private.event_streams where guild_id=g));
end$f$;
revoke all on function public.mpd_web_bootstrap_v1(uuid) from public,anon,service_role;
grant execute on function public.mpd_web_bootstrap_v1(uuid) to authenticated;
-- Existing native branch remains byte-for-byte unchanged after the new branch.
create or replace function mp_private.registration_identity_v1(profile_ jsonb)returns jsonb
language plpgsql security definer set search_path='' as $function$
declare a jsonb;g text:='1549887981014360166';uid uuid;did text;k_ text;
begin
 foreach k_ in array array['sourceId','guid','realm']loop if jsonb_typeof(profile_->k_)is distinct from'string'then raise exception 'INVALID_PROFILE';end if;end loop;
 a:=mp_private.discord_account_v1();uid:=(a->>'user_id')::uuid;did:=a->>'discord_user_id';
 if jsonb_typeof(profile_)is distinct from'object'or not(profile_?&array['sourceId','guid','realm'])or(profile_-array['sourceId','guid','realm'])<>'{}'::jsonb or length(profile_->>'sourceId')not between 1 and 128 or length(profile_->>'guid')not between 1 and 128 or length(profile_->>'realm')not between 1 and 128 or profile_->>'guid'!~'^Player-[A-Za-z0-9-]+$'then raise exception 'INVALID_PROFILE' using errcode='22023';end if;
 if not exists(select 1 from public.discord_members where guild_id=g and discord_user_id=did and status='active')or not exists(select 1 from public.sync_state where guild_id=g and last_success_at>now()-interval '15 minutes')then raise exception 'GUILD_MEMBERSHIP_REQUIRED'using errcode='42501';end if;
 if left(profile_->>'sourceId',4)='WEB-'then
  if not mp_private.settings_staff_record_active_v1(uid)or not mp_private.allowed(g,'events.read')or not exists(select 1 from mp_private.staff_accounts where guild_id=g and user_id=uid and active and verified_at is not null)
   or not exists(select 1 from mp_private.web_client_profiles_v1 w join auth.sessions s on s.id=w.session_id and s.user_id=w.user_id where w.guild_id=g and w.user_id=uid and w.source_id=profile_->>'sourceId'and w.profile=profile_ and w.session_id=(auth.jwt()->>'session_id')::uuid and w.expires_at>now()and(s.not_after is null or s.not_after>now()))
   then raise exception 'WEB_PROFILE_REQUIRED'using errcode='42501';end if;
  return jsonb_build_object('userId',uid,'discordId',did,'guildId',g);
 end if;
 if not exists(select 1 from public.character_links l join public.wow_characters c on c.guild_id=l.guild_id and c.id=l.character_id where l.guild_id=g and l.discord_user_id=did and l.status='active'and c.wow_guid=profile_->>'guid'and lower(c.realm)=lower(profile_->>'realm'))then raise exception 'PERSONAL_LINK_REQUIRED'using errcode='42501';end if;
 return jsonb_build_object('userId',uid,'discordId',did,'guildId',g);
end$function$;
-- Same snapshot permissions, limits, token and source basis as the native route.
-- Add effective MPD/MPT-only specializations; do not write to Raid-Helper.
create function public.mpd_web_snapshot_v1(g text,section_ text,e uuid default null,token_ text default null,after_ text default null,n integer default 64)returns jsonb
language plpgsql security definer set search_path='' as $f$
declare d jsonb;docs_ jsonb;
begin
 d:=mp_private.event_snapshot_impl(g,section_,e,token_,after_,n);
 if d->>'status'='OK'and section_='REGISTRATIONS'then
  select coalesce(jsonb_agg(case when h.registration_id is null then r else r||jsonb_build_object('class_code',h.class_code,'specs',jsonb_build_array(jsonb_build_object('raw',h.spec_name)),'comps_spec_change',jsonb_build_object('originalSpec',r#>>'{specs,0,raw}','revision',h.revision::text))end order by ord),'[]'::jsonb)into docs_
  from jsonb_array_elements(d->'documents')with ordinality t(r,ord)left join mp_private.comps_specializations_v1 h on h.guild_id=g and h.event_id=e and h.registration_id=(r->>'id')::uuid;
  d:=jsonb_set(d,'{documents}',docs_);
 end if;return d;
end$f$;
revoke all on function public.mpd_web_snapshot_v1(text,text,uuid,text,text,integer) from public,anon,service_role;
grant execute on function public.mpd_web_snapshot_v1(text,text,uuid,text,text,integer) to authenticated;
commit;
