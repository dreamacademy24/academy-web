-- Preserve the actual requester separately from the staff member approving it.
alter table public.online_change_requests add column if not exists request_source text check (request_source in ('staff','parent','unknown'));
alter table public.online_sessions add column if not exists schedule_change jsonb;
comment on column public.online_sessions.schedule_change is 'Latest confirmed date/time edit provenance; no changes to attendance or billing.';
CREATE OR REPLACE FUNCTION public.approve_online_single_change(p_request uuid, p_note text, p_by text, p_confirmed_time text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare r public.online_change_requests%rowtype; s public.online_sessions%rowtype; assigned uuid; chosen_time text; plan jsonb; ci date; co date; target_phase text; source_phase text;
begin
 select * into r from public.online_change_requests where id=p_request;
 if not found then raise exception 'REQUEST_MISSING'; end if;
 select tutor_id into assigned from public.online_enrollments where id=r.enrollment_id for update;
 select * into r from public.online_change_requests where id=p_request for update;
 if r.status<>'pending' or r.req_type<>'single' then raise exception 'REQUEST_NOT_PENDING'; end if;
 if assigned is not null and r.teacher_status is distinct from 'approved' then raise exception 'TEACHER_APPROVAL_REQUIRED'; end if;
 select * into s from public.online_sessions where id=r.session_id and enrollment_id=r.enrollment_id for update;
 if not found or s.status<>'scheduled' then raise exception 'SESSION_MISSING_OR_PROCESSED'; end if;
 chosen_time:=coalesce(p_confirmed_time,r.req_time_kr);
 if chosen_time is not null and chosen_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then raise exception 'CONFIRMED_TIME_REQUIRED'; end if;
 if assigned is not null then
  perform pg_advisory_xact_lock(hashtext('online-tutor:'||assigned::text));
  if exists(select 1 from public.online_sessions other_s join public.online_enrollments other_e on other_e.id=other_s.enrollment_id where other_s.id<>s.id and other_s.status='scheduled' and other_e.status in ('active','scheduled') and coalesce(other_s.tutor_id,other_e.tutor_id)=assigned and other_s.scheduled_date=coalesce(r.req_date,s.scheduled_date) and left(other_s.scheduled_time_kr,5)=coalesce(chosen_time,left(s.scheduled_time_kr,5))) then raise exception 'TUTOR_CONFLICT'; end if;
 end if;

 select package_plan into plan from public.online_enrollments where id=r.enrollment_id;
 target_phase:=s.package_phase;
 if plan is not null then
   select min(checkin_date),max(checkout_date) into ci,co from public.bookings where id in(select value::uuid from jsonb_array_elements_text(plan->'bookingIds'));
   if ci is null or co is null then raise exception 'PACKAGE_DESTINATION_REQUIRED'; end if;
   source_phase:=coalesce(s.package_phase,case when s.scheduled_date<ci then 'pre' else 'post' end);
   target_phase:=case when coalesce(r.req_date,s.scheduled_date)<ci then 'pre' when coalesce(r.req_date,s.scheduled_date)>co then 'post' else null end;
   if target_phase is null then raise exception 'PACKAGE_STAY_DATE'; end if;
   perform public.transfer_online_package_credit(r.enrollment_id,source_phase,target_phase);
 end if;
 update public.online_sessions set scheduled_date=coalesce(r.req_date,s.scheduled_date),scheduled_time_kr=coalesce(chosen_time,s.scheduled_time_kr),scheduled_time_ph=case when chosen_time is null then s.scheduled_time_ph else to_char(chosen_time::time-interval '1 hour','HH24:MI') end,schedule_locked=true,package_phase=target_phase,
 schedule_change=case when s.scheduled_date is distinct from coalesce(r.req_date,s.scheduled_date) or left(s.scheduled_time_kr,5) is distinct from coalesce(chosen_time,left(s.scheduled_time_kr,5))
 then jsonb_build_object('source',coalesce(r.request_source,'unknown'),'fromDate',s.scheduled_date,'toDate',coalesce(r.req_date,s.scheduled_date),'fromTime',left(s.scheduled_time_kr,5),'toTime',coalesce(chosen_time,left(s.scheduled_time_kr,5)),'changedAt',now(),'requestId',r.id,'kind','changed')
 else s.schedule_change end where id=s.id;
 update public.online_change_requests set status='approved',admin_status='approved',admin_note=case when chosen_time is distinct from r.req_time_kr then concat_ws(E'\n',nullif(p_note,''),'확정 수업 시간 (한국): '||chosen_time||' / 요청: '||coalesce(r.req_time_kr,'시간 유지')) else p_note end,processed_by=p_by,processed_at=now() where id=r.id;
 update public.online_enrollments set end_date=(select max(scheduled_date) from public.online_sessions where enrollment_id=r.enrollment_id),updated_at=now() where id=r.enrollment_id;
end $function$
;
CREATE OR REPLACE FUNCTION public.save_online_package_plan(p_id uuid, p_existing boolean, p_snapshot text, p_student_key text, p_enrollment jsonb, p_plan jsonb, p_rows jsonb, p_today date)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare v_total integer:=(p_plan->>'total')::integer; v_pre integer:=(p_plan->'pre'->>'count')::integer; v_post integer:=(p_plan->'post'->>'count')::integer; v_part jsonb; v_item jsonb; v_booking uuid; v_tutor uuid:=nullif(p_enrollment->>'tutor_id','')::uuid; v_days text[]; v_time text; v_from date;
begin
 perform pg_advisory_xact_lock(hashtext('online-package:'||(p_enrollment->>'customer_user_id')||':'||p_student_key));
 if p_existing then
   perform 1 from public.online_enrollments where id=p_id for update;
   if not found then raise exception 'STALE'; end if;
   perform 1 from public.online_sessions where enrollment_id=p_id for update;
   if public.online_package_snapshot(p_id)<>p_snapshot then raise exception 'STALE'; end if;
 else
   if exists(select 1 from public.online_enrollments where id=p_id) then raise exception 'SOURCE_USED'; end if;
 end if;
 if v_total<1 or v_pre<0 or v_post<0 or v_pre+v_post<>v_total then raise exception 'INVALID_COUNT'; end if;
 if exists(select 1 from public.online_change_requests where enrollment_id=p_id and status='pending') then raise exception 'PENDING_REQUEST'; end if;
 for v_booking in select value::uuid from jsonb_array_elements_text(p_plan->'bookingIds') loop
   if exists(select 1 from public.online_package_sources where booking_id=v_booking and student_key=p_student_key and enrollment_id<>p_id) then raise exception 'SOURCE_USED'; end if;
 end loop;
 -- All writes below roll back together on any error. Recorded rows and IDs are never changed.
 if v_tutor is not null then
   perform pg_advisory_xact_lock(hashtext('online-tutor:'||v_tutor::text));
   if exists(select 1 from jsonb_array_elements(p_rows) r join public.online_sessions s on s.scheduled_date=(r->>'date')::date and left(s.scheduled_time_kr,5)=r->>'time' join public.online_enrollments e on e.id=s.enrollment_id where e.id<>p_id and coalesce(s.tutor_id,e.tutor_id)=v_tutor and e.status in ('active','scheduled') and s.status in ('scheduled','makeup')) then raise exception 'TUTOR_CONFLICT'; end if;
 end if;
 v_part:=case when v_pre>0 then p_plan->'pre' else p_plan->'post' end;
 select array_agg(value order by value) into v_days from jsonb_array_elements_text(v_part->'days');
 v_time:=v_part->'times'->>(v_part->'days'->>0);
 if not p_existing then
   insert into public.online_enrollments(id,student_name,customer_user_id,enrollment_type,start_date,total_sessions,used_sessions,days_of_week) values(p_id,p_enrollment->>'student_name',p_enrollment->>'customer_user_id','free_package',(p_enrollment->>'start_date')::date,v_total,0,v_days);
 end if;
 update public.online_enrollments set
  student_name=p_enrollment->>'student_name',student_name_en=p_enrollment->>'student_name_en',student_birth_year=p_enrollment->>'student_birth_year',customer_user_id=p_enrollment->>'customer_user_id',tutor_id=v_tutor,level=p_enrollment->>'level',notes=p_enrollment->>'notes',status=p_enrollment->>'status',portal_open=(p_enrollment->>'portal_open')::boolean,
  total_sessions=v_total,pre_sessions=v_pre,post_sessions=v_post,used_sessions=(p_enrollment->>'used_sessions')::integer,package_plan=p_plan,package_booking_id=(p_plan->'bookingIds'->>0)::uuid,
  start_date=(p_enrollment->>'start_date')::date,end_date=(p_enrollment->>'end_date')::date,duration_weeks=(p_enrollment->>'duration_weeks')::integer,class_duration_weeks=ceil(v_total/3.0),class_period=case when v_pre>0 and v_post>0 then 'split' when v_pre>0 then 'pre' else 'post' end,
  days_of_week=v_days,class_time_kr=v_time,class_time_ph=to_char(v_time::time-interval '1 hour','HH24:MI'),day_times=v_part->'times',sessions_per_week=cardinality(v_days),updated_at=now()
 where id=p_id;
 delete from public.online_package_sources where enrollment_id=p_id;
 insert into public.online_package_sources(booking_id,student_key,enrollment_id) select value::uuid,p_student_key,p_id from jsonb_array_elements_text(p_plan->'bookingIds');
 delete from public.online_sessions where enrollment_id=p_id and status='scheduled' and scheduled_date>=p_today and not coalesce(is_makeup_added,false) and original_session_id is null and coalesce(note,'')='' and coalesce(session_note,'')='' and coalesce(attitude,'')='' and coalesce(attitude_note,'')='' and recorded_at is null and not schedule_locked;
 for v_item in select value from jsonb_array_elements(p_rows) loop
   if (v_item->>'date')::date<p_today then raise exception 'INVALID_PAST_DATE'; end if;
   insert into public.online_sessions(enrollment_id,tutor_id,session_number,scheduled_date,scheduled_time_kr,scheduled_time_ph,status,package_phase,schedule_change) values(p_id,v_tutor,(v_item->>'number')::integer,(v_item->>'date')::date,v_item->>'time',to_char((v_item->>'time')::time-interval '1 hour','HH24:MI'),'scheduled',v_item->>'phase',v_item->'schedule_change');
 end loop;
 return p_id;
end $function$
;
