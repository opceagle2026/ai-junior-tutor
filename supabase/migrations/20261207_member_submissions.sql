-- Apply in staging before production. Reviewer IDs are provisioned by the operator.
begin;
create schema if not exists opc_private;
revoke all on schema opc_private from public, anon, authenticated;
grant usage on schema opc_private to authenticated;
create table opc_private.submission_reviewers (
  user_id uuid primary key references auth.users(id) on delete cascade
);
revoke all on opc_private.submission_reviewers from public, anon, authenticated;
create function opc_private.is_submission_reviewer() returns boolean
language sql stable security definer set search_path = ''
as $$ select exists (select 1 from opc_private.submission_reviewers where user_id=(select auth.uid())); $$;
revoke all on function opc_private.is_submission_reviewer() from public, anon;
grant execute on function opc_private.is_submission_reviewer() to authenticated;

create table public.member_submissions (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null check (length(btrim(title)) between 1 and 120),
  kind text not null check (kind in ('question','material')),
  source_note text not null check (length(btrim(source_note)) between 1 and 400),
  extension text not null check (extension in ('pdf','png','jpg','webp')),
  object_path text generated always as (user_id::text||'/'||id::text||'.'||extension) stored,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users(id) on delete set null,
  review_note text not null default '' check (length(review_note)<=400),
  question_count integer not null default 0 check (question_count between 0 and 20)
);
create index member_submissions_created_idx on public.member_submissions(created_at desc);
create index member_submissions_user_idx on public.member_submissions(user_id,created_at desc);
alter table public.member_submissions enable row level security;
revoke all on public.member_submissions from public, anon, authenticated;
grant select on public.member_submissions to authenticated;
grant insert (id,title,kind,source_note,extension) on public.member_submissions to authenticated;
create policy member_submissions_read on public.member_submissions for select to authenticated
using (user_id=(select auth.uid()) or (select opc_private.is_submission_reviewer()));
create policy member_submissions_add on public.member_submissions for insert to authenticated
with check (user_id=(select auth.uid()) and status='pending');

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('member-submissions','member-submissions',false,10485760,array['application/pdf','image/png','image/jpeg','image/webp']);
create policy member_files_add on storage.objects for insert to authenticated with check (
  bucket_id='member-submissions' and exists (
    select 1 from public.member_submissions s
    where s.object_path=name and s.user_id=(select auth.uid()) and s.status='pending'
  )
);
create policy member_files_read on storage.objects for select to authenticated using (
  bucket_id='member-submissions' and exists (
    select 1 from public.member_submissions s where s.object_path=name
  )
);

create function opc_private.may_read_member_file(object_name text) returns boolean
language sql stable security definer set search_path = ''
as $$ select auth.uid() is not null and exists(select 1 from public.member_submissions s where s.object_path=object_name and (s.user_id=auth.uid() or opc_private.is_submission_reviewer())); $$;
create function opc_private.may_add_member_file(object_name text) returns boolean
language sql stable security definer set search_path = ''
as $$ select auth.uid() is not null and exists(select 1 from public.member_submissions s where s.object_path=object_name and s.user_id=auth.uid() and s.status='pending'); $$;
-- Grant only the boolean check used by Storage policies; this does not disclose other members' paths.
grant usage on schema opc_private to anon;
revoke all on function opc_private.may_read_member_file(text), opc_private.may_add_member_file(text) from public;
grant execute on function opc_private.may_read_member_file(text), opc_private.may_add_member_file(text) to anon, authenticated;

-- Restrictive safeguards also apply if older public Storage policies are permissive.
create policy member_files_read_boundary on storage.objects as restrictive for select to public using (
  bucket_id is distinct from 'member-submissions' or opc_private.may_read_member_file(name)
);
create policy member_files_insert_boundary on storage.objects as restrictive for insert to public with check (
  bucket_id is distinct from 'member-submissions' or opc_private.may_add_member_file(name)
);
create policy member_files_no_replace on storage.objects as restrictive for update to public
using (bucket_id is distinct from 'member-submissions') with check (bucket_id is distinct from 'member-submissions');
create policy member_files_no_delete on storage.objects as restrictive for delete to public
using (bucket_id is distinct from 'member-submissions');

create function public.review_member_submission(submission_id uuid, decision text, note text, items jsonb)
returns integer language plpgsql security definer set search_path=''
as $$
declare s public.member_submissions%rowtype; item record; n integer=0; src uuid;
begin
  if not opc_private.is_submission_reviewer() then raise exception '需要管理者審核權限' using errcode='42501'; end if;
  if decision is null or decision not in ('approved','rejected') or length(btrim(coalesce(note,''))) not between 1 and 400 then
    raise exception '請填寫審核說明並指定處理方式';
  end if;
  select * into s from public.member_submissions where id=submission_id for update;
  if not found or s.status<>'pending' then raise exception '找不到待審送件，或已由其他管理者處理'; end if;
  if decision='approved' then
    if not exists(select 1 from storage.objects where bucket_id='member-submissions' and name=s.object_path) then
      raise exception '尚未收到附件';
    end if;
    if items is null or jsonb_typeof(items)<>'array' then raise exception '缺少逐題資料'; end if;
    if jsonb_array_length(items) not between 1 and 20 then raise exception '單次核准須含 1 至 20 道題'; end if;
    insert into public.sources(title,grade,file_path,file_name,file_type,file_size,status,subject,unit)
    values ('已審核會員投稿｜'||left(s.id::text,8),items->0->>'grade','reviewed-member/'||s.id::text,'逐題審核紀錄','text/plain',0,'completed',items->0->>'subject','會員投稿')
    returning id into src;
    for item in select * from jsonb_to_recordset(items) as x(subject text,grade text,unit text,stem text,options jsonb,answer text,explanation text,question_type text)
    loop
      if coalesce(item.subject,'') not in ('國語文','英語文','數學','歷史','地理','公民與社會','生物','理化','地球科學','自然','社會') or
         coalesce(item.grade,'') not in ('國一','國二','國三') or coalesce(item.question_type,'') not in ('選擇題','填充題','計算題','簡答題') or
         length(btrim(coalesce(item.unit,''))) not between 1 and 100 or
         length(btrim(coalesce(item.stem,''))) not between 1 and 4000 or
         length(btrim(coalesce(item.answer,''))) not between 1 and 2000 or
         length(btrim(coalesce(item.explanation,''))) not between 1 and 4000 then raise exception '題幹、科目、年級、正解或解析不完整'; end if;
      if item.question_type='選擇題' then
        if coalesce(item.answer,'') !~ '^[A-D]$' or item.options is null or jsonb_typeof(item.options)<>'array' then raise exception '選擇題須填入四個選項及 A 至 D 的正解'; end if;
        if jsonb_array_length(item.options)<>4 or exists(select 1 from jsonb_array_elements_text(item.options) with ordinality as o(v,i)
            where v is null or length(btrim(v)) not between 4 and 500 or left(v,3)<>substring('ABCD',i::integer,1)||'. ') then
          raise exception '選項格式不符';
        end if;
      elsif item.options is not null then raise exception '非選擇題不得附選項';
      end if;
      if exists(select 1 from public.questions q where q.subject=item.subject and q.grade=item.grade
                and regexp_replace(q.question_text,'[[:space:]]+','','g')=regexp_replace(item.stem,'[[:space:]]+','','g')) then
        raise exception '題幹已存在；未寫入本次送審的任何題目';
      end if;
      insert into public.questions(source_id,subject,grade,unit,knowledge_point,question_type,difficulty,question_text,options,answer,explanation,tags,approved)
      values(src,item.subject,item.grade,btrim(item.unit),btrim(item.unit),item.question_type,'中等',btrim(item.stem),item.options,btrim(item.answer),
             btrim(item.explanation),array['新增','會員投稿','已審核'],true);
      n=n+1;
    end loop;
  end if;
  update public.member_submissions set status=decision,review_note=btrim(note),reviewed_at=now(),reviewed_by=auth.uid(),question_count=n where id=s.id;
  return n;
end; $$;
revoke all on function public.review_member_submission(uuid,text,text,jsonb) from public, anon;
grant execute on function public.review_member_submission(uuid,text,text,jsonb) to authenticated;
commit;
