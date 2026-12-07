-- Staged with the legacy API auth changes. Do not enable before seeding and verifying
-- reviewer access and validating real teacher/admin flows in an isolated deployment.
begin;
do $preflight$
begin
  if not exists(select 1 from opc_private.submission_reviewers) then
    raise exception 'Provision a verified reviewer before enabling the question write boundary';
  end if;
end $preflight$;
create function public.can_manage_tutor_questions() returns boolean language sql stable security definer set search_path=''
as $$ select opc_private.is_submission_reviewer(); $$;
revoke all on function public.can_manage_tutor_questions() from public,anon;
grant execute on function public.can_manage_tutor_questions() to authenticated;
alter table public.questions enable row level security;
revoke insert, update, delete, truncate, trigger, references on public.questions from public,anon;
revoke truncate, trigger, references on public.questions from authenticated;
-- Read behavior is kept during this reversible write-only hardening change.
create policy opc_existing_question_read on public.questions for select to anon,authenticated using (true);
create policy opc_editor_question_insert on public.questions for insert to authenticated
with check ((select opc_private.is_submission_reviewer()));
create policy opc_editor_question_update on public.questions for update to authenticated
using ((select opc_private.is_submission_reviewer())) with check ((select opc_private.is_submission_reviewer()));
create policy opc_editor_question_delete on public.questions for delete to authenticated
using ((select opc_private.is_submission_reviewer()));
create policy opc_question_insert_boundary on public.questions as restrictive for insert to authenticated
with check ((select opc_private.is_submission_reviewer()));
create policy opc_question_update_boundary on public.questions as restrictive for update to authenticated
using ((select opc_private.is_submission_reviewer())) with check ((select opc_private.is_submission_reviewer()));
create policy opc_question_delete_boundary on public.questions as restrictive for delete to authenticated
using ((select opc_private.is_submission_reviewer()));
commit;
