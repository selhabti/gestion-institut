-- Suivi de mémorisation V3 : parts flexibles, consolidation, tour permanent.
-- Idempotent. RLS identique au modèle V2 : is_staff en lecture,
-- has_permission('recitations') en écriture.
-- À appliquer d'abord sur la branche Neon e2e. Ne pas exécuter en prod sans accord.

create table if not exists public.suivi_eleves (
  eleve_id uuid primary key references public.members(id),
  riwaya text not null check (riwaya in ('hafs','warsh')),
  sens text not null default 'avant' check (sens in ('avant','remontee')),
  mode text not null default 'page' check (mode in ('page','sourate','quart','libre')),
  debut_sourate int not null,
  debut_verset int not null,
  parts_par_semaine int not null default 1 check (parts_par_semaine >= 1),
  duree_tour int not null default 6 check (duree_tour >= 1),
  plafond_pages numeric not null default 30 check (plafond_pages > 0),
  max_consolidation int not null default 3 check (max_consolidation >= 1),
  acquis_initial jsonb not null default '[]',
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  check (sens = 'avant' or mode in ('sourate','libre'))
);

create table if not exists public.seances_suivi (
  id uuid primary key default gen_random_uuid(),
  eleve_id uuid not null references public.members(id),
  samedi date not null check (extract(isodow from samedi) = 6),
  brouillon jsonb not null,
  saisie jsonb,
  note int check (note between 1 and 5),
  commentaire text,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  unique (eleve_id, samedi)
);

create index if not exists seances_suivi_eleve_samedi_idx
  on public.seances_suivi (eleve_id, samedi);

alter table public.suivi_eleves enable row level security;
alter table public.seances_suivi enable row level security;

drop policy if exists suivi_eleves_select on public.suivi_eleves;
create policy suivi_eleves_select on public.suivi_eleves
  for select to authenticated
  using (public.is_staff(auth.uid()));

drop policy if exists suivi_eleves_write on public.suivi_eleves;
create policy suivi_eleves_write on public.suivi_eleves
  for all to authenticated
  using (public.has_permission(auth.uid(), 'recitations'))
  with check (public.has_permission(auth.uid(), 'recitations'));

drop policy if exists seances_suivi_select on public.seances_suivi;
create policy seances_suivi_select on public.seances_suivi
  for select to authenticated
  using (public.is_staff(auth.uid()));

drop policy if exists seances_suivi_write on public.seances_suivi;
create policy seances_suivi_write on public.seances_suivi
  for all to authenticated
  using (public.has_permission(auth.uid(), 'recitations'))
  with check (public.has_permission(auth.uid(), 'recitations'));
