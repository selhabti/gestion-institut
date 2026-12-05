-- =============================================================================
-- Zayed — tarifs de cotisation personnalisables
-- À exécuter sur la base Zayed uniquement (jamais Attanzil).
-- Le code fonctionne avec un repli localStorage tant que ce SQL n'est pas appliqué.
-- =============================================================================

begin;

create table if not exists public.payment_tarifs (
  group_type text primary key,
  amount numeric(10, 2) not null check (amount >= 0),
  updated_at timestamptz not null default now()
);

insert into public.payment_tarifs (group_type, amount)
values
  ('Jeudi', 15),
  ('Dimanche', 20),
  ('Lundi', 20),
  ('Mercredi', 20),
  ('Samedi', 20),
  ('Samedi+Dimanche', 20)
on conflict (group_type) do nothing;

-- Le tarif Jeudi passe de 10 € à 15 € pour les tables déjà créées.
-- Les mois antérieurs à 2026-12 conservent les anciens tarifs côté application.
update public.payment_tarifs
set amount = 15, updated_at = now()
where group_type = 'Jeudi' and amount = 10;

alter table public.payment_tarifs enable row level security;

-- Lecture : tout utilisateur authentifié (écran Paiements/Finances).
drop policy if exists payment_tarifs_staff on public.payment_tarifs;
drop policy if exists payment_tarifs_select on public.payment_tarifs;
drop policy if exists payment_tarifs_write on public.payment_tarifs;

create policy payment_tarifs_select on public.payment_tarifs
  for select to authenticated
  using (public.is_staff(auth.uid()));

-- Écriture : admin ou super admin uniquement.
create policy payment_tarifs_write on public.payment_tarifs
  for all to authenticated
  using (public.is_admin(auth.uid()))
  with check (public.is_admin(auth.uid()));

grant select, insert, update, delete on public.payment_tarifs to authenticated;

commit;
