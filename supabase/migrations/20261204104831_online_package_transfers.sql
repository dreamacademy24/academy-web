create table if not exists public.online_package_transfers (
  booking_id uuid primary key references public.bookings (id) on delete restrict,
  from_student_key text not null check (length(from_student_key) > 0),
  to_student_key text not null check (length(to_student_key) > 0),
  sessions integer not null check (sessions between 1 and 312),
  created_at timestamptz not null default now(),
  check (from_student_key <> to_student_key)
);

alter table public.online_package_transfers enable row level security;
revoke all on public.online_package_transfers from public, anon, authenticated;
grant select, insert, update, delete on public.online_package_transfers to service_role;

create or replace function public.guard_online_package_transfer_claim()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  expected_sessions integer;
  recorded_sessions jsonb;
begin
  -- Use the same booking lock when recording a transfer or claiming credits.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('online-package-transfer:' || new.booking_id::text, 0));

  select case when t.from_student_key = new.student_key then -t.sessions else t.sessions end
    into expected_sessions
  from public.online_package_transfers t
  where t.booking_id = new.booking_id
    and new.student_key in (t.from_student_key, t.to_student_key);
  if not found then
    return new;
  end if;

  select e.package_plan -> 'creditTransfers' -> new.booking_id::text
    into recorded_sessions
  from public.online_enrollments e where e.id = new.enrollment_id;
  if recorded_sessions is distinct from pg_catalog.to_jsonb(expected_sessions) then
    raise exception 'STALE_PACKAGE_TRANSFER' using errcode = '40001';
  end if;
  return new;
end;
$$;

revoke all on function public.guard_online_package_transfer_claim() from public, anon, authenticated;
grant execute on function public.guard_online_package_transfer_claim() to service_role;

create trigger guard_online_package_transfer_claim
before insert or update on public.online_package_sources
for each row execute function public.guard_online_package_transfer_claim();
