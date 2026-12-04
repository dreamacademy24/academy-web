create table public.speaking_check_sessions (
 id uuid primary key default gen_random_uuid(), student_name text not null check(length(student_name) between 1 and 80),
 age_band text not null check(age_band in ('younger','older')), version text not null, questions jsonb not null check(jsonb_array_length(questions)=10),
 token_hash text not null unique, ip_hash text not null, consent_at timestamptz not null default now(),
 status text not null default 'draft' check(status in ('draft','submitted','reviewed')),
 created_at timestamptz not null default now(), expires_at timestamptz not null default now()+interval '72 hours',
 submitted_at timestamptz, reviewed_at timestamptz, reviewed_by uuid references public.staff_accounts(id),
 review_note text not null default '' check(length(review_note)<=5000), updated_at timestamptz not null default now()
);
create index speaking_check_recent on public.speaking_check_sessions(created_at desc);
create index speaking_check_rate on public.speaking_check_sessions(ip_hash,created_at);
create index speaking_check_reviewer on public.speaking_check_sessions(reviewed_by);
create table public.speaking_check_answers (
 session_id uuid references public.speaking_check_sessions(id) on delete cascade, question_id text not null,
 kind text not null check(kind in ('recorded','skipped')), object_path text, mime text, bytes integer, duration numeric,
 attempt_id uuid not null, translation_used boolean not null default false, updated_at timestamptz not null default now(),
 primary key(session_id,question_id),
 check((kind='skipped' and object_path is null and bytes is null and duration is null) or
 (kind='recorded' and object_path is not null and mime is not null and bytes between 1000 and 3145728 and duration between 1 and 90))
);
alter table public.speaking_check_sessions enable row level security;
alter table public.speaking_check_answers enable row level security;
revoke all on public.speaking_check_sessions,public.speaking_check_answers from anon,authenticated;
grant all on public.speaking_check_sessions,public.speaking_check_answers to service_role;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values
 ('prearrival-speaking','prearrival-speaking',false,3145728,array['audio/webm','video/webm','audio/mp4','video/mp4','audio/x-m4a','audio/ogg','application/ogg']);
create function public.speaking_check_start(p_name text,p_age text,p_version text,p_questions jsonb,p_token text,p_ip text)
returns uuid language plpgsql security invoker set search_path=public as $$
declare sid uuid;
begin
 perform pg_advisory_xact_lock(hashtextextended('speaking:'||p_ip,0));
 if (select count(*) from speaking_check_sessions where ip_hash=p_ip and created_at>now()-interval '1 hour')>=30 then raise exception 'rate_limit'; end if;
 insert into speaking_check_sessions(student_name,age_band,version,questions,token_hash,ip_hash) values(p_name,p_age,p_version,p_questions,p_token,p_ip) returning id into sid;
 return sid;
end $$;
create function public.speaking_check_answer(p_id uuid,p_token text,p_question text,p_kind text,p_path text,p_mime text,p_bytes integer,p_duration numeric,p_attempt uuid,p_translation boolean)
returns void language plpgsql security invoker set search_path=public as $$
declare s speaking_check_sessions;
begin
 select * into s from speaking_check_sessions where id=p_id and token_hash=p_token for update;
 if s.id is null then raise exception 'unauthorized'; end if;
 if s.status<>'draft' or s.expires_at<now() then raise exception 'closed'; end if;
 if not exists(select 1 from jsonb_array_elements(s.questions) q where q->>'id'=p_question) then raise exception 'unknown_question'; end if;
 insert into speaking_check_answers(session_id,question_id,kind,object_path,mime,bytes,duration,attempt_id,translation_used)
 values(p_id,p_question,p_kind,p_path,p_mime,p_bytes,p_duration,p_attempt,p_translation)
 on conflict(session_id,question_id) do update set kind=excluded.kind,object_path=excluded.object_path,mime=excluded.mime,bytes=excluded.bytes,duration=excluded.duration,attempt_id=excluded.attempt_id,translation_used=excluded.translation_used,updated_at=now();
end $$;
create function public.speaking_check_submit(p_id uuid,p_token text)
returns timestamptz language plpgsql security invoker set search_path=public as $$
declare s speaking_check_sessions;
begin
 select * into s from speaking_check_sessions where id=p_id and token_hash=p_token for update;
 if s.id is null then raise exception 'unauthorized'; end if;
 if s.status<>'draft' then return s.submitted_at; end if;
 if s.expires_at<now() then raise exception 'expired'; end if;
 if exists(select 1 from jsonb_array_elements(s.questions) q where not exists(select 1 from speaking_check_answers a where a.session_id=p_id and a.question_id=q->>'id')) then raise exception 'incomplete'; end if;
 update speaking_check_sessions set status='submitted',submitted_at=now(),updated_at=now() where id=p_id returning submitted_at into s.submitted_at;
 return s.submitted_at;
end $$;
revoke all on function public.speaking_check_start(text,text,text,jsonb,text,text),public.speaking_check_answer(uuid,text,text,text,text,text,integer,numeric,uuid,boolean),public.speaking_check_submit(uuid,text) from public,anon,authenticated;
grant execute on function public.speaking_check_start(text,text,text,jsonb,text,text),public.speaking_check_answer(uuid,text,text,text,text,text,integer,numeric,uuid,boolean),public.speaking_check_submit(uuid,text) to service_role;
