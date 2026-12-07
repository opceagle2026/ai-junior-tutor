begin;
create function public.delete_tutor_question_checked(target_question uuid)
returns boolean language plpgsql security definer set search_path=''
as $$
begin
 if not opc_private.is_submission_reviewer() then
   raise exception '需要題庫管理權限' using errcode='42501';
 end if;
 if not exists(select 1 from public.questions where id=target_question for update) then
   return false;
 end if;
 delete from public.wrong_answers where question_id=target_question;
 delete from public.questions where id=target_question;
 return found;
end;
$$;
revoke all on function public.delete_tutor_question_checked(uuid) from public,anon;
grant execute on function public.delete_tutor_question_checked(uuid) to authenticated;
commit;
