begin;
-- Bookmarks are private to the member who created them. Runtime roles reach
-- them only through the security-definer read/action APIs.
create table community.bookmarks (
  member_id uuid not null references community.members(community_id) on delete cascade,
  post_id uuid not null references community.posts(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (member_id, post_id)
);
create index community_saved_posts on community.bookmarks(member_id, created_at desc, post_id);

alter table community.bookmarks enable row level security;
alter table community.bookmarks force row level security;
revoke all on community.bookmarks from public, anon, authenticated, service_role;

create or replace function community_private.read_api(proof text,op text,args jsonb default '{}') returns jsonb language plpgsql security definer set search_path='' as $$
declare a uuid:=community_private.actor(proof); t uuid; bucket integer; begin
 if not community_private.ready() then raise exception 'Not configured' using errcode='55000'; end if;
 if op='me' then return (select jsonb_build_object('username',username,'professional',community_private.is_professional(a),'moderator',community_private.is_moderator(a),'consentVersion',(select value from community_private.settings where key='consent_version')) from community.members where community_id=a); end if;
 if op='tags' then return coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name,'slug',slug) order by name) from community.tags where active),'[]'); end if;
 bucket:=(select (value #>> '{}')::integer from community_private.settings where key='timestamp_bucket_seconds');
 if bucket is null or bucket<=0 then raise exception 'Invalid configuration' using errcode='55000'; end if;
 if op in ('feed','post') then
  return coalesce((select jsonb_agg(x.payload order by x.published_at desc,x.id desc) from (
   select p.id,p.published_at,jsonb_build_object('id',p.id,'title',r.title,'body',r.body,'username',m.username,'owned',p.author_id=a,
    'publishedAt',to_timestamp(floor(extract(epoch from p.published_at)/bucket)*bucket),
    'tags',coalesce((select jsonb_agg(jsonb_build_object('id',g.id,'name',g.name)) from community.post_tags pt join community.tags g on g.id=pt.tag_id where pt.post_id=p.id),'[]'),
    'badges',coalesce((select jsonb_agg(role) from community_private.role_grants where community_id=p.author_id and verification_status='verified' and revoked_at is null),'[]'),
    'bookmarked',exists(select 1 from community.bookmarks b where b.post_id=p.id and b.member_id=a),
    'replyCount',(select count(*) from community.comments where post_id=p.id and state='published')) payload
   from community.posts p join community_private.revisions r on r.id=p.published_revision_id join community.members m on m.community_id=p.author_id
   where p.state='published' and (op<>'post' or p.id=(args->>'id')::uuid)
    and (args->>'tag' is null or exists(select 1 from community.post_tags where post_id=p.id and tag_id=(args->>'tag')::uuid))
    and (args->>'before' is null or (p.published_at,p.id)<(select published_at,id from community.posts where id=(args->>'before')::uuid and state='published'))
   order by p.published_at desc,p.id desc limit 20) x),'[]');
 end if;
 if op='bookmarks' then
  return coalesce((select jsonb_agg(x.payload order by x.created_at desc,x.id desc) from (
   select p.id,b.created_at,jsonb_build_object('id',p.id,'title',r.title,'body',r.body,'username',m.username,'owned',p.author_id=a,
    'publishedAt',to_timestamp(floor(extract(epoch from p.published_at)/bucket)*bucket),
    'tags',coalesce((select jsonb_agg(jsonb_build_object('id',g.id,'name',g.name)) from community.post_tags pt join community.tags g on g.id=pt.tag_id where pt.post_id=p.id),'[]'),
    'badges',coalesce((select jsonb_agg(role) from community_private.role_grants where community_id=p.author_id and verification_status='verified' and revoked_at is null),'[]'),
    'bookmarked',true,
    'replyCount',(select count(*) from community.comments where post_id=p.id and state='published')) payload
   from community.bookmarks b join community.posts p on p.id=b.post_id join community_private.revisions r on r.id=p.published_revision_id join community.members m on m.community_id=p.author_id
   where b.member_id=a and p.state='published'
    and (args->>'before' is null or (b.created_at,b.post_id)<(select created_at,post_id from community.bookmarks where member_id=a and post_id=(args->>'before')::uuid))
   order by b.created_at desc,b.post_id desc limit 20) x),'[]');
 end if;
 if op='comments' then
  if not exists(select 1 from community.posts where id=(args->>'postId')::uuid and state='published') then raise exception 'Not found' using errcode='P0002'; end if;
  return coalesce((select jsonb_agg(x.payload order by x.created_at,x.id) from (
   select c.id,c.created_at,jsonb_build_object('id',c.id,'parentId',c.parent_id,'body',case when c.state='removed' then 'Comment removed' else r.body end,'username',case when c.state='removed' then null else m.username end,'owned',c.author_id=a,'removed',c.state='removed','hasReplies',exists(select 1 from community.comments z where z.parent_id=c.id and z.state in ('published','removed'))) payload
   from community.comments c left join community_private.revisions r on r.id=c.published_revision_id join community.members m on m.community_id=c.author_id
   where c.post_id=(args->>'postId')::uuid and c.state in ('published','removed') and c.parent_id is not distinct from (args->>'parentId')::uuid
   and (args->>'before' is null or (c.created_at,c.id)>(select created_at,id from community.comments where id=(args->>'before')::uuid and post_id=c.post_id and state in ('published','removed')))
   order by c.created_at,c.id limit 20) x),'[]');
 end if;
 if op='threads' then return coalesce((select jsonb_agg(jsonb_build_object('id',x.id,'closed',x.closed_at is not null,'username',m.username)) from community_private.care_threads x join community.members m on m.community_id=x.subject_id where community_private.can_thread(a,x.id)),'[]'); end if;
 if op='messages' then
  t:=(args->>'id')::uuid;
  if not community_private.can_thread(a,t) then raise exception 'Forbidden' using errcode='42501'; end if;
  return coalesce((select jsonb_agg(x.payload order by x.created_at,x.id) from (
   select z.id,z.created_at,jsonb_build_object('id',z.id,'body',z.body,'senderType',z.sender_type,'username',case when z.sender_type='professional' then coalesce((select display_name from community_private.role_grants where community_id=z.sender_id and role in ('doctor','therapist') and verification_status='verified' and revoked_at is null and display_name is not null limit 1),m.username) else m.username end,'createdAt',z.created_at) payload from community_private.messages z left join community.members m on m.community_id=z.sender_id
   where z.thread_id=t and (args->>'before' is null or (z.created_at,z.id)>(select created_at,id from community_private.messages where id=(args->>'before')::uuid and thread_id=t)) order by z.created_at,z.id limit 50) x),'[]');
 end if;
 if op in ('cases','review') then
  if not community_private.is_professional(a) then raise exception 'Forbidden' using errcode='42501'; end if;
  if op='review' then return coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'title',r.title,'body',r.body,'state',r.state,'tier',r.tier)) from community_private.revisions r join community_private.cases z on (z.post_id=r.post_id or z.comment_id=r.comment_id) where z.id=(args->>'id')::uuid and z.assigned_id=a and r.state in ('held','error')),'[]'); end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id',z.id,'username',m.username,'tier',z.tier,'status',z.status,'reason',z.reason,'postId',z.post_id,'commentId',z.comment_id,'threadId',x.id,'respondedAt',z.responded_at,'responseDue',z.response_due,'revealRequestId',rr.id)) from community_private.cases z join community.members m on m.community_id=z.subject_id join community_private.care_threads x on x.case_id=z.id left join community_private.reveal_requests rr on rr.case_id=z.id and rr.status in ('pending','approved') where z.assigned_id=a and z.status<>'closed'),'[]');
 end if;
 if op='queue' then
  if not community_private.is_professional(a) or not exists(select 1 from community_private.settings where key='on_call' and value @> to_jsonb(array[a::text])) then raise exception 'Forbidden' using errcode='42501'; end if;
  -- Unassigned queue exposes no subject, text, post, username or thread information.
  return coalesce((select jsonb_agg(jsonb_build_object('id',id,'tier',tier) order by case tier when 'urgent' then 0 when 'soon' then 1 else 2 end,created_at) from community_private.cases where assigned_id is null and status<>'closed'),'[]');
 end if;
 raise exception 'Unknown operation' using errcode='22023';
end $$;
revoke all on function community_private.read_api(text,text,jsonb) from public,anon,authenticated,service_role;
grant execute on function community_private.read_api(text,text,jsonb) to medbrief_community_runtime;

create or replace function community_private.action_api(proof text,op text,args jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare a uuid:=community_private.actor(proof); p uuid; c uuid; owner uuid; k uuid; t uuid; item uuid; key_id uuid:=(args->>'requestKey')::uuid; saved record; z record; result jsonb; begin
 if not community_private.ready() then raise exception 'Not configured' using errcode='55000'; end if;
 if key_id is null then raise exception 'Key required' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(hashtextextended(a::text||key_id::text,0));
 select * into saved from community_private.idempotency where member_id=a and key=key_id;
 if found then if saved.operation<>op then raise exception 'Key reused' using errcode='22023'; end if; return saved.response; end if;
 if op in ('report','help') then
  if args->>'targetType'='post' then p:=(args->>'id')::uuid; select author_id into owner from community.posts where id=p and (state='published' or author_id=a);
  elsif args->>'targetType'='comment' then c:=(args->>'id')::uuid; select author_id into owner from community.comments where id=c and (state='published' or author_id=a); end if;
  if owner is null then raise exception 'Not found' using errcode='P0002'; end if;
  if op='help' then
   if owner<>a then raise exception 'Forbidden' using errcode='42501'; end if; k:=community_private.open_case(p,c,'urgent','author_help',a);
  else
   if not exists(select 1 from community.members where community_id=a and joined_at<=now()-make_interval(secs=>((select value #>> '{}' from community_private.settings where key='minimum_account_age_hours')::double precision)*3600)) then raise exception 'Not eligible' using errcode='42501'; end if;
   insert into community_private.reports(reporter_id,post_id,comment_id,category) values(a,p,c,args->>'category') on conflict do nothing;
   if args->>'category'='worried' then k:=community_private.open_case(p,c,'soon','member_concern',a);
   elsif (select count(distinct reporter_id) from community_private.reports where (post_id=p or comment_id=c) and category='abuse')>=(select (value #>> '{}')::integer from community_private.settings where key='reporter_threshold') then k:=community_private.open_case(p,c,'normal','content_report',a); end if;
  end if; result:='{"received":true}';
 elsif op in ('bookmark','unbookmark') then
  item:=(args->>'id')::uuid;
  if not exists(select 1 from community.posts where id=item and state='published') then raise exception 'Not found' using errcode='P0002'; end if;
  if op='bookmark' then insert into community.bookmarks(member_id,post_id) values(a,item) on conflict do nothing;
  else delete from community.bookmarks where member_id=a and post_id=item; end if;
  result:=jsonb_build_object('bookmarked',op='bookmark');
 elsif op in ('remove_post','remove_comment') then
  if op='remove_post' then update community.posts set state='removed' where id=(args->>'id')::uuid and author_id=a returning id into item;
  else update community.comments set state='removed' where id=(args->>'id')::uuid and author_id=a returning id into item; end if;
  if item is null then raise exception 'Not found' using errcode='P0002'; end if; result:='{"removed":true}';
 elsif op='claim_case' then
  if not community_private.is_professional(a) or not exists(select 1 from community_private.settings where key='on_call' and value @> to_jsonb(array[a::text])) then raise exception 'Forbidden' using errcode='42501'; end if;
  k:=(args->>'id')::uuid;
  select * into z from community_private.cases where id=k and status<>'closed' for update;
  if not found or (z.assigned_id is not null and z.assigned_id<>a) then raise exception 'Unavailable' using errcode='42501'; end if;
  update community_private.cases set assigned_id=a where id=k;
  select id into t from community_private.care_threads where case_id=k;
  insert into community_private.care_participants values(t,a,null) on conflict(thread_id,professional_id) do update set revoked_at=null;
  insert into community_private.case_events(case_id,actor_id,event) values(k,a,'assigned'); result:=jsonb_build_object('threadId',t);
 elsif op='respond' then
  t:=(args->>'id')::uuid;
  select z0.* into z from community_private.cases z0 join community_private.care_threads x on x.case_id=z0.id where x.id=t and x.subject_id=a for update of z0;
  if not found or z.status='closed' then raise exception 'Unavailable' using errcode='42501'; end if;
  if coalesce(args->>'kind','') not in ('opened','okay','help') then raise exception 'Invalid response' using errcode='22023'; end if;
  insert into community_private.responses(case_id,kind) values(z.id,args->>'kind');
  if args->>'kind'='opened' then insert into community_private.receipts(message_id,recipient_id) select id,a from community_private.messages where thread_id=t and sender_type<>'mother' on conflict do nothing; end if;
  update community_private.cases set status='responded',responded_at=now(),tier=case when args->>'kind'='help' then 'urgent' else tier end where id=z.id;
  insert into community_private.case_events(case_id,actor_id,event) values(z.id,a,'response_'||(args->>'kind')); result:='{"received":true}';
 elsif op in ('register_device','unregister_device') then
  if coalesce(length(args->>'token'),0) not between 1 and 4096 then raise exception 'Invalid token' using errcode='22023'; end if;
  if op='register_device' then insert into community_private.devices values(a,args->>'token') on conflict(token) do update set member_id=excluded.member_id;
  else delete from community_private.devices where member_id=a and token=args->>'token'; end if; result:='{"received":true}';
 else raise exception 'Unknown operation' using errcode='22023'; end if;
 insert into community_private.idempotency values(a,key_id,op,result); return result;
end $$;
revoke all on function community_private.action_api(text,text,jsonb) from public,anon,authenticated,service_role,medbrief_community_worker;
grant execute on function community_private.action_api(text,text,jsonb) to medbrief_community_runtime;
commit;
