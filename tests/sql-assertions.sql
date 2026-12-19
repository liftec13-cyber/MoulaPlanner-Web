select set_config('test.uid','11111111-1111-4111-8111-111111111111',false),set_config('test.session','22222222-2222-4222-8222-222222222222',false),set_config('test.discord','123456789012345678',false);

select public.test_assert(not has_function_privilege('anon','public.mpd_web_bootstrap_v1(uuid)','EXECUTE'),'anonymous bootstrap denied');
select public.test_assert(has_function_privilege('authenticated','public.mpd_web_bootstrap_v1(uuid)','EXECUTE'),'authenticated bootstrap callable');
select public.test_assert(not has_table_privilege('authenticated','mp_private.web_client_profiles_v1','SELECT'),'registry private');
select public.test_assert((select relrowsecurity from pg_class where oid='mp_private.web_client_profiles_v1'::regclass),'registry RLS enabled');

-- A web session must not overwrite the native login, even when it logs out.
insert into auth.sessions values('99999999-9999-4999-8999-999999999999','11111111-1111-4111-8111-111111111111',null);
insert into mp_private.settings_staff_enrollments_v1 values('1549887981014360166','11111111-1111-4111-8111-111111111111','123456789012345678','99999999-9999-4999-8999-999999999999','ACTIVE');
select public.mpd_web_session_v1();
select public.test_assert((select session_id='99999999-9999-4999-8999-999999999999'::uuid from mp_private.settings_staff_enrollments_v1),'web login preserves native enrollment session');
select public.test_assert(mp_private.settings_staff_record_active_v1(auth.uid()),'native session still valid');

create temp table web_test as select public.mpd_web_bootstrap_v1('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')d;
select public.test_assert((select d->>'configRevision'='1'and d->'profile'->>'realm'='Discord'from web_test),'bootstrap config and profile');
select public.test_assert((select expires_at between now()and now()+interval '15 minutes'from mp_private.web_client_profiles_v1),'expiry bounded');
select public.test_assert((select mp_private.registration_identity_v1(d->'profile')->>'userId'=auth.uid()::text from web_test),'web staff works without WoW link');
select public.test_assert((select public.mpd_web_bootstrap_v1('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')->'profile'=d->'profile'from web_test),'renewal keeps source ID');
select public.test_error($q$select mp_private.registration_identity_v1(jsonb_set((select d->'profile'from web_test),'{guid}','"Player-Web-forged"'))$q$,'WEB_PROFILE_REQUIRED');
select public.test_error($q$select mp_private.registration_identity_v1(jsonb_set((select d->'profile'from web_test),'{realm}','"Forged"'))$q$,'WEB_PROFILE_REQUIRED');
select set_config('test.session','33333333-3333-4333-8333-333333333333',false);
select public.test_error($q$select mp_private.registration_identity_v1((select d->'profile'from web_test))$q$,'WEB_PROFILE_REQUIRED');
select set_config('test.session','22222222-2222-4222-8222-222222222222',false);
update mp_private.web_client_profiles_v1 set expires_at=now()-interval '1 second';
select public.test_error($q$select mp_private.registration_identity_v1((select d->'profile'from web_test))$q$,'WEB_PROFILE_REQUIRED');
select public.mpd_web_bootstrap_v1('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
update mp_private.staff_accounts set active=false;
select public.test_error($q$select public.mpd_web_bootstrap_v1('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')$q$,'STAFF_REQUIRED');
select public.test_error($q$select mp_private.registration_identity_v1((select d->'profile'from web_test))$q$,'WEB_PROFILE_REQUIRED');
update mp_private.staff_accounts set active=true;
update public.sync_state set last_success_at=now()-interval '16 minutes';
select public.test_error($q$select public.mpd_web_bootstrap_v1('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')$q$,'STAFF_REQUIRED');
update public.sync_state set last_success_at=now();
update public.discord_members set status='left';
select public.test_error($q$select public.mpd_web_bootstrap_v1('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')$q$,'STAFF_REQUIRED');
update public.discord_members set status='active';
select set_config('test.uid','44444444-4444-4444-8444-444444444444',false);
select public.test_error($q$select public.mpd_web_bootstrap_v1('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')$q$,'STAFF_REQUIRED');
select public.test_error($q$select mp_private.registration_identity_v1((select d->'profile'from web_test))$q$,'WEB_PROFILE_REQUIRED');
select set_config('test.uid','11111111-1111-4111-8111-111111111111',false);
-- Preserve the original native character-link behavior.
insert into public.wow_characters values('1549887981014360166','cccccccc-cccc-4ccc-8ccc-cccccccccccc','Player-TEST-1','Forever');
insert into public.character_links values('1549887981014360166','cccccccc-cccc-4ccc-8ccc-cccccccccccc','123456789012345678','active');
select public.test_assert(mp_private.registration_identity_v1('{"sourceId":"MPT-test","guid":"Player-TEST-1","realm":"Forever"}')->>'userId'=auth.uid()::text,'native linked profile preserved');
select public.test_error($q$select mp_private.registration_identity_v1('{"sourceId":"MPT-test","guid":"Player-TEST-2","realm":"Forever"}')$q$,'PERSONAL_LINK_REQUIRED');
select public.test_error($q$select mp_private.registration_identity_v1('{"sourceId":"MPT-test","guid":"Player-TEST-1","realm":"Forever","extra":"bad"}')$q$,'INVALID_PROFILE');
insert into mp_private.comps_specializations_v1 values('1549887981014360166','dddddddd-dddd-4ddd-8ddd-dddddddddddd','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',null,2,'WARRIOR','Fury');
select public.test_assert(public.mpd_web_snapshot_v1('1549887981014360166','REGISTRATIONS','dddddddd-dddd-4ddd-8ddd-dddddddddddd')#>>'{documents,0,specs,0,raw}'='Fury','effective specialization visible');
select public.test_assert(public.mpd_web_snapshot_v1('1549887981014360166','REGISTRATIONS','dddddddd-dddd-4ddd-8ddd-dddddddddddd')#>>'{documents,0,comps_spec_change,originalSpec}'='Protection','registration specialization preserved for trace');
select public.test_assert(public.mpd_web_snapshot_v1('1549887981014360166','REGISTRATIONS','eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee')#>>'{documents,0,specs,0,raw}'='Protection','overlay restricted to selected event');
select public.test_assert(public.mpd_web_snapshot_v1('1549887981014360166','REGISTRATIONS','dddddddd-dddd-4ddd-8ddd-dddddddddddd')->>'token'='unchanged','coherent token retained');
delete from mp_private.staff_permissions where permission='registrations.read';
select public.test_error($q$select public.mpd_web_snapshot_v1('1549887981014360166','REGISTRATIONS','dddddddd-dddd-4ddd-8ddd-dddddddddddd')$q$,'DENIED');
select 'SQL security and native regression checks completed' as result;
