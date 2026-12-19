-- Isolated PostgreSQL fixtures only. No real Discord identities or guild data.
create role anon;create role authenticated;create role service_role;
create schema auth;create schema mp_private;
create function auth.uid()returns uuid language sql stable as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
create function auth.jwt()returns jsonb language sql stable as $$select jsonb_build_object('session_id',current_setting('test.session',true),'exp',extract(epoch from now()+interval '1 hour')::bigint)$$;
create table auth.sessions(id uuid primary key,user_id uuid,not_after timestamptz);
create table public.discord_members(guild_id text,discord_user_id text,status text,departure_pending boolean default false,left_at timestamptz);
create table public.sync_state(guild_id text,last_success_at timestamptz);
create table public.character_links(guild_id text,character_id uuid,discord_user_id text,status text);
create table public.wow_characters(guild_id text,id uuid,wow_guid text,realm text);
create table mp_private.staff_accounts(guild_id text,user_id uuid,active boolean,verified_at timestamptz);
create table mp_private.staff_permissions(guild_id text,user_id uuid,permission text);
create table mp_private.event_streams(guild_id text,config_revision bigint);
create table mp_private.comps_specializations_v1(guild_id text,event_id uuid,registration_id uuid,operation_id uuid,revision bigint,class_code text,spec_name text);
create function mp_private.allowed(g text,p text)returns boolean language sql stable as $$select exists(select 1 from mp_private.staff_accounts a join mp_private.staff_permissions s using(guild_id,user_id)where a.guild_id=g and a.user_id=auth.uid()and a.active and s.permission=p)$$;
create function mp_private.settings_staff_record_active_v1(actor_ uuid)returns boolean language sql stable as $$select exists(select 1 from mp_private.staff_accounts where user_id=actor_ and active)$$;
create function mp_private.discord_account_v1()returns jsonb language sql as $$select jsonb_build_object('user_id',auth.uid(),'discord_user_id',current_setting('test.discord'))$$;
create function public.mpd_staff_session_v1()returns jsonb language sql as $$select jsonb_build_object('schema',1,'role',case when mp_private.allowed('1549887981014360166','events.read')then'STAFF'else'MEMBER'end,'permissions','[]'::jsonb)$$;
create function mp_private.event_snapshot_impl(g text,section_ text,e uuid,token_ text,after_ text,n integer)returns jsonb language plpgsql as $$begin if not mp_private.allowed(g,'registrations.read')then raise exception 'DENIED'using errcode='42501';end if;return jsonb_build_object('status','OK','token','unchanged','sourceBasis',jsonb_build_object('sourceHead','1'),'documents',jsonb_build_array(jsonb_build_object('id','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','specs',jsonb_build_array(jsonb_build_object('raw','Protection')),'class_code','WARRIOR','revision','3')));end$$;
create function public.test_assert(v boolean,label text)returns void language plpgsql as $$begin if v is distinct from true then raise exception 'FAIL: %',label;end if;raise notice 'PASS: %',label;end$$;
create function public.test_error(sql_ text,expected_ text)returns void language plpgsql as $$declare m text;begin begin execute sql_;exception when others then get stacked diagnostics m=message_text;if m like '%'||expected_||'%'then raise notice 'PASS rejected: %',expected_;return;end if;raise exception 'Wrong error: %',m;end;raise exception 'FAIL did not reject: %',expected_;end$$;
select set_config('test.uid','11111111-1111-4111-8111-111111111111',false),set_config('test.session','22222222-2222-4222-8222-222222222222',false),set_config('test.discord','123456789012345678',false);
insert into auth.sessions values('22222222-2222-4222-8222-222222222222','11111111-1111-4111-8111-111111111111',null);
insert into public.discord_members(guild_id,discord_user_id,status)values('1549887981014360166','123456789012345678','active');
insert into public.sync_state values('1549887981014360166',now());
insert into mp_private.staff_accounts values('1549887981014360166','11111111-1111-4111-8111-111111111111',true,now());
insert into mp_private.staff_permissions values('1549887981014360166','11111111-1111-4111-8111-111111111111','events.read'),('1549887981014360166','11111111-1111-4111-8111-111111111111','registrations.read');
insert into mp_private.event_streams values('1549887981014360166',1);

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


create table auth.users(id uuid primary key,banned_until timestamptz);
create table auth.identities(user_id uuid,provider text,provider_id text,identity_data jsonb);
create table mp_private.settings_staff_enrollments_v1(guild_id text,user_id uuid,discord_id text,session_id uuid,state text);
create table mp_private.settings_staff_policy_v1(guild_id text,enabled boolean,revision bigint);
create function mp_private.staff_discord_listed_v1(id_ text)returns boolean language sql as $$select id_='123456789012345678'$$;
insert into auth.users values('11111111-1111-4111-8111-111111111111',null);
insert into auth.identities values('11111111-1111-4111-8111-111111111111','discord','123456789012345678','{"sub":"123456789012345678"}');
insert into mp_private.settings_staff_policy_v1 values('1549887981014360166',true,1);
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

-- REFERENCE SOURCE ONLY. Not an executable migration or permission to apply.
CREATE OR REPLACE FUNCTION mp_private.allowed(g text, p text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$

 select auth.uid()is not null and exists(select 1 from mp_private.staff_accounts a join mp_private.staff_permissions r using(guild_id,user_id)

 where a.guild_id=g and a.user_id=auth.uid()and a.active and a.verified_at is not null and r.permission=p)

 and mp_private.settings_staff_record_active_v1(auth.uid());

$function$
