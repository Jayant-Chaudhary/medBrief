\set ON_ERROR_STOP on
begin;
-- Isolated synthetic fixtures only. No real members, content or credentials.
insert into auth.users values ('60000000-0000-0000-0000-000000000001'),('60000000-0000-0000-0000-000000000002'),('60000000-0000-0000-0000-000000000003'),('60000000-0000-0000-0000-000000000004');
insert into public.profiles values('60000000-0000-0000-0000-000000000001','Synthetic Author','0000000000');
insert into community_private.settings values
 ('enabled','true'),('consent_version','"test-v1"'),('outreach_text','"Synthetic support message"'),('tier_hours','{"urgent":1,"soon":2,"normal":3}'),
 ('reporter_threshold','2'),('minimum_account_age_hours','0'),('on_call','[]'),('retention_policy','"test only"'),('reveal_minutes','1'),('emergency_protocol','"test only"'),('publication_delay_seconds','{"min":0,"max":0}'),('timestamp_bucket_seconds','3600'),('single_approver_allowed','true');
-- The configuration gate needs one verified on-call professional, all synthetic.
insert into community.members(community_id,username) values('60000000-0000-0000-0000-000000000004','synthetic_doctor');
insert into identity_private.community_links(auth_user_id,community_id) values('60000000-0000-0000-0000-000000000004','60000000-0000-0000-0000-000000000004');
insert into community_private.role_grants(community_id,role,verification_status,granted_by,display_name) values('60000000-0000-0000-0000-000000000004','doctor','verified','60000000-0000-0000-0000-000000000004','Synthetic Doctor');
update community_private.settings set value='["60000000-0000-0000-0000-000000000004"]' where key='on_call';
select identity_private.issue_capability('60000000-0000-0000-0000-000000000001','test-v1') as author \gset
select identity_private.issue_capability('60000000-0000-0000-0000-000000000002','test-v1') as reporter_one \gset
select identity_private.issue_capability('60000000-0000-0000-0000-000000000003','test-v1') as reporter_two \gset
update community.members set username='quiet_orchard' where community_id=community_private.actor(:'author');
update community.members set username='steady_river' where community_id=community_private.actor(:'reporter_one');
update community.members set username='gentle_harbor' where community_id=community_private.actor(:'reporter_two');

set local role medbrief_community_worker;
select community_private.submit_screened(:'author','create_post','{"title":"Synthetic distress post","body":"Synthetic body one","tags":[],"state":"normal","tier":"normal","requestKey":"60000000-0000-4000-8000-000000000101"}') ->> 'id' as post_distress \gset
select community_private.submit_screened(:'author','create_post','{"title":"Synthetic privacy post","body":"Synthetic body two","tags":[],"state":"normal","tier":"normal","requestKey":"60000000-0000-4000-8000-000000000102"}') ->> 'id' as post_privacy \gset
select community_private.submit_screened(:'author','create_post','{"title":"Synthetic content post","body":"Synthetic body three","tags":[],"state":"normal","tier":"normal","requestKey":"60000000-0000-4000-8000-000000000103"}') ->> 'id' as post_content \gset
select community_private.submit_screened(:'author','create_post','{"title":"Synthetic alias post","body":"Synthetic body four","tags":[],"state":"normal","tier":"normal","requestKey":"60000000-0000-4000-8000-000000000104"}') ->> 'id' as post_alias \gset
select community_private.worker_tick();
reset role;
select set_config('test.post_distress',:'post_distress',true),
       set_config('test.post_privacy',:'post_privacy',true),
       set_config('test.post_content',:'post_content',true),
       set_config('test.post_alias',:'post_alias',true),
       set_config('test.reporter_one',:'reporter_one',true),
       set_config('test.reporter_two',:'reporter_two',true) \gset

-- A worry about the author and a privacy concern each open their own soon case.
set local role medbrief_community_runtime;
select community_private.action_api(:'reporter_one','report',jsonb_build_object('id',:'post_distress','targetType','post','category','distress','requestKey',gen_random_uuid()));
select community_private.action_api(:'reporter_one','report',jsonb_build_object('id',:'post_privacy','targetType','post','category','personal_info','requestKey',gen_random_uuid()));
-- One content report is not yet the threshold.
select community_private.action_api(:'reporter_one','report',jsonb_build_object('id',:'post_content','targetType','post','category','spam','requestKey',gen_random_uuid()));
-- The original reason still works for app builds that have not updated.
select community_private.action_api(:'reporter_one','report',jsonb_build_object('id',:'post_alias','targetType','post','category','worried','requestKey',gen_random_uuid()));
reset role;
do $$ begin
 if exists(select 1 from community_private.cases where post_id=current_setting('test.post_content')::uuid) then raise exception 'Content case opened below the reporter threshold'; end if;
 if not exists(select 1 from community_private.cases where post_id=current_setting('test.post_distress')::uuid and tier='soon' and reason='member_concern') then raise exception 'Distress report did not open a soon member_concern case'; end if;
 if not exists(select 1 from community_private.cases where post_id=current_setting('test.post_privacy')::uuid and tier='soon' and reason='privacy_concern') then raise exception 'Personal information report did not open a soon privacy_concern case'; end if;
 if not exists(select 1 from community_private.cases where post_id=current_setting('test.post_alias')::uuid and tier='soon' and reason='member_concern') then raise exception 'Older worried reason no longer opens a case'; end if;
 if (select count(*) from community_private.cases where post_id=current_setting('test.post_distress')::uuid)<>1 then raise exception 'Distress report opened more than one case'; end if;
end $$;

-- A second reporter with a different content reason reaches the shared threshold.
set local role medbrief_community_runtime;
select community_private.action_api(:'reporter_two','report',jsonb_build_object('id',:'post_content','targetType','post','category','misinformation','requestKey',gen_random_uuid()));
reset role;
do $$ begin
 if not exists(select 1 from community_private.cases where post_id=current_setting('test.post_content')::uuid and tier='normal' and reason='content_report') then raise exception 'Content reasons did not reach the shared threshold'; end if;
 if (select count(distinct reporter_id) from community_private.reports where post_id=current_setting('test.post_content')::uuid)<>2 then raise exception 'Content reports not both recorded'; end if;
end $$;

-- A reason outside the fixed list is refused by the table check, never stored.
set local role medbrief_community_runtime;
do $$ begin
 begin perform community_private.action_api(current_setting('test.reporter_one'),'report',jsonb_build_object('id',current_setting('test.post_content')::uuid,'targetType','post','category','diagnosis','requestKey',gen_random_uuid())); raise exception 'Unknown report reason accepted'; exception when check_violation then null; end;
end $$;
reset role;
do $$ begin
 if exists(select 1 from community_private.reports where category='diagnosis') then raise exception 'Unknown report reason stored'; end if;
end $$;

rollback;
\echo 'Report reasons passed.';
