-- ============================================================
-- Clinic Discovery & Patient Visit Requests (#38)
-- ============================================================

alter table public.clinician_details
  add column if not exists clinic_name text,
  add column if not exists clinic_address text,
  add column if not exists city text,
  add column if not exists postal_code text,
  add column if not exists latitude double precision,
  add column if not exists longitude double precision,
  add column if not exists accepting_patients boolean not null default true;

do $$
begin
  if not exists (
    select 1
    from pg_enum e
    join pg_type t on e.enumtypid = t.oid
    where t.typname = 'appointment_status' and e.enumlabel = 'requested'
  ) then
    alter type public.appointment_status add value 'requested';
  end if;
end$$;

alter table public.appointments
  add column if not exists request_reason text;

create index if not exists idx_clinician_details_discovery
  on public.clinician_details (is_verified, accepting_patients)
  where is_verified = true and accepting_patients = true;
