-- ============================================================
-- OSS Storage Bucket & RLS Alignment Migration
-- ============================================================
-- Brings local migrations in line with the live Supabase schema:
--   1. Ensures the private `consult-audio` bucket exists.
--   2. Enables RLS on `public.appointment_lab_reports` with scoped
--      patient/clinician policies (all backend routes use service role).
--
-- Note: Do NOT add a broad client-facing storage.objects policy for
-- `consult-audio`; audio chunks are encrypted and streamed exclusively
-- through the Express API using HMAC-signed proxy URLs.
-- ============================================================

-- 1. Private storage bucket for encrypted consultation audio chunks.
insert into storage.buckets (id, name, public)
values ('consult-audio', 'consult-audio', false)
on conflict (id) do nothing;

-- 2. Enable Row Level Security on appointment_lab_reports.
alter table public.appointment_lab_reports enable row level security;

drop policy if exists "Patients can view own shared report links" on public.appointment_lab_reports;
create policy "Patients can view own shared report links"
  on public.appointment_lab_reports
  for select
  using (
    exists (
      select 1 from public.lab_reports lr
      where lr.id = appointment_lab_reports.lab_report_id
        and lr.patient_id = auth.uid()
    )
  );

drop policy if exists "Clinicians can view shared report links for their appointments" on public.appointment_lab_reports;
create policy "Clinicians can view shared report links for their appointments"
  on public.appointment_lab_reports
  for select
  using (
    exists (
      select 1 from public.appointments a
      where a.id = appointment_lab_reports.appointment_id
        and a.clinician_id = auth.uid()
    )
  );

drop policy if exists "Patients can share own reports with appointments" on public.appointment_lab_reports;
create policy "Patients can share own reports with appointments"
  on public.appointment_lab_reports
  for insert
  with check (
    exists (
      select 1 from public.lab_reports lr
      where lr.id = appointment_lab_reports.lab_report_id
        and lr.patient_id = auth.uid()
    )
    and exists (
      select 1 from public.appointments a
      where a.id = appointment_lab_reports.appointment_id
        and a.patient_id = auth.uid()
    )
  );

drop policy if exists "Patients can unshare own reports from appointments" on public.appointment_lab_reports;
create policy "Patients can unshare own reports from appointments"
  on public.appointment_lab_reports
  for delete
  using (
    exists (
      select 1 from public.lab_reports lr
      where lr.id = appointment_lab_reports.lab_report_id
        and lr.patient_id = auth.uid()
    )
  );
