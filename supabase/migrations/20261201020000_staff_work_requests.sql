create table public.staff_work_requests (
 id text primary key,
 task_id text not null references public.staff_tasks(id) on delete cascade,
 source_id text not null,
 source_kind text not null check(source_kind in ('task','comment')),
 source_author text not null,
 request_text text not null,
 target_thread_id text not null default '01a086a6-9710-7db1-810c-80043618ff22',
 status text not null default 'queued' check(status in ('queued','dispatched','running','completed','failed','superseded')),
 created_at timestamptz not null default now(),
 dispatched_at timestamptz,
 result_comment_id text,
 last_error text
);
alter table public.staff_work_requests enable row level security;
revoke all on public.staff_work_requests from public,anon,authenticated;
grant all on public.staff_work_requests to service_role;
create index staff_work_requests_pending_idx on public.staff_work_requests(status,created_at);
create index staff_work_requests_task_idx on public.staff_work_requests(task_id,created_at);

create function public.staff_task_has_dream(single_assignee text, multiple jsonb)
returns boolean language plpgsql immutable set search_path=public as $$
begin
 if single_assignee='system' then return true; end if;
 if jsonb_typeof(multiple)='string' then
   begin multiple := (multiple #>> '{}')::jsonb; exception when others then return false; end;
 end if;
 return coalesce(multiple @> '["system"]'::jsonb,false);
end $$;

create function public.enqueue_staff_work_request()
returns trigger language plpgsql security definer set search_path=public as $$
declare
 task public.staff_tasks%rowtype;
 content text;
 author_id text;
 source_key text;
 source_type text;
 destination text := '01a086a6-9710-7db1-810c-80043618ff22';
begin
 if tg_table_name='staff_task_comments' then
   if new.from_id='system' then return new; end if;
   if tg_op='UPDATE' and new.text is not distinct from old.text then return new; end if;
   select * into task from public.staff_tasks where id=new.task_id;
   if not found then return new; end if;
   if not (public.staff_task_has_dream(task.assignee,task.assignees)
     or coalesce(new.mention_ids,'[]'::jsonb) @> '["system"]'::jsonb
     or coalesce(new.text,'') ~* '@(dream|드림이)'
     or exists(select 1 from public.staff_work_requests where task_id=task.id)) then return new; end if;
   content := new.text; author_id:=new.from_id;source_key:=new.id;source_type:='comment';
 else
   if new.done or not public.staff_task_has_dream(new.assignee,new.assignees) then return new; end if;
   if tg_op='UPDATE' and row(new.title,new.note,new.assignee,new.assignees) is not distinct from row(old.title,old.note,old.assignee,old.assignees) then return new; end if;
   if new.created_by='system' then return new; end if;
   task:=new;content:=coalesce(new.title,'')||E'\n'||coalesce(new.note,'');author_id:=new.created_by;source_key:=new.id;source_type:='task';
 end if;
 -- Follow-up comments inherit the last destination unless explicitly redirected.
 select coalesce((select target_thread_id from public.staff_work_requests where task_id=task.id order by created_at desc limit 1),destination) into destination;
 if content ~ '(직원홈|직원 홈)' then destination:='01a086a6-9710-7db1-810c-80043618ff22';
 elsif content ~ '(구글 앱|구글앱|게스트 앱|게스트앱)' then destination:='01a0fb44-5f3f-74a1-bc87-50df9717c23e';
 end if;
 insert into public.staff_work_requests(id,task_id,source_id,source_kind,source_author,request_text,target_thread_id)
 values(md5(source_type||':'||source_key||':'||coalesce(content,'')),task.id,source_key,source_type,coalesce(author_id,''),coalesce(content,''),destination)
 on conflict(id) do nothing;
 return new;
end $$;
revoke all on function public.enqueue_staff_work_request() from public,anon,authenticated;
revoke all on function public.staff_task_has_dream(text,jsonb) from public,anon,authenticated;
create trigger staff_task_work_enqueue after insert or update of title,note,assignee,assignees on public.staff_tasks for each row execute function public.enqueue_staff_work_request();
create trigger staff_comment_work_enqueue after insert or update of text on public.staff_task_comments for each row execute function public.enqueue_staff_work_request();
