alter table public.speaking_check_sessions
  add column age_years smallint,
  add constraint speaking_check_exact_age_matches_band check (
    age_years is null or (
      age_years between 0 and 120
      and age_band = case when age_years < 11 then 'younger' else 'older' end
    )
  );

create function public.speaking_check_start_with_age(
  p_name text, p_age_years integer, p_version text, p_questions jsonb, p_token text, p_ip text
) returns uuid
language plpgsql security invoker set search_path = public as $$
declare
  session_id uuid;
begin
  if p_age_years is null or p_age_years not between 0 and 120 then
    raise exception 'invalid_age';
  end if;

  session_id := public.speaking_check_start(
    p_name, case when p_age_years < 11 then 'younger' else 'older' end,
    p_version, p_questions, p_token, p_ip
  );
  update public.speaking_check_sessions set age_years = p_age_years where id = session_id;
  return session_id;
end;
$$;

revoke all on function public.speaking_check_start_with_age(text, integer, text, jsonb, text, text)
  from public, anon, authenticated;
grant execute on function public.speaking_check_start_with_age(text, integer, text, jsonb, text, text)
  to service_role;
