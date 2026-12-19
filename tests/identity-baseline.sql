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
