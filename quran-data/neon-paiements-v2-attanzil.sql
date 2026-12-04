-- =============================================================================
-- Migration paiements V2 — périmètre Attanzil uniquement.
-- Idempotente et transactionnelle. À appliquer sur e2e ; le même script sert
-- de SQL de production (ne pas exécuter en production sans accord).
--
-- Sauvegardes conservées : payment_plan_sauvegarde_20261204,
-- payments_sauvegarde_20261204.
-- =============================================================================

begin;

-- ---------------------------------------------------------------------------
-- 0. Sauvegardes avant toute modification
-- ---------------------------------------------------------------------------
create table if not exists public.payment_plan_sauvegarde_20261204 as
  select * from public.payment_plan;

create table if not exists public.payments_sauvegarde_20261204 as
  select * from public.payments;

-- Les triggers sont recréés à la fin : on les retire pendant la reprise pour
-- que le script reste idempotent même après une première migration.
drop trigger if exists payments_immutable_v2 on public.payments;
drop trigger if exists payments_no_delete_v2 on public.payments;
drop trigger if exists payment_plan_paid_v2 on public.payment_plan;

-- ---------------------------------------------------------------------------
-- 1. Montants en numeric(10,2)
-- ---------------------------------------------------------------------------
alter table public.payments
  alter column amount type numeric(10,2) using round(amount::numeric, 2);

alter table public.payment_plan
  alter column amount type numeric(10,2) using round(amount::numeric, 2);

-- ---------------------------------------------------------------------------
-- 2. Normalisation Option B des dates d'échéance (règle générale, sans id)
--    n°1 : 1er du mois de due_date, ou de created_at si due_date est NULL.
--    n°k>=2 : greatest(1er du mois n°1 + (k-1) mois,
--                     2026-12-01 + (k-2) mois).
-- ---------------------------------------------------------------------------
with base as (
  select
    pp.member_id,
    date_trunc(
      'month',
      coalesce(
        pp.due_date::timestamp,
        pp.created_at at time zone 'Europe/Paris'
      )
    )::date as base_date
  from public.payment_plan pp
  where pp.number = 1
),
calc as (
  select
    pp.id,
    case
      when pp.number = 1 then b.base_date
      else greatest(
        (b.base_date + make_interval(months => pp.number - 1))::date,
        ('2026-12-01'::date + make_interval(months => pp.number - 2))::date
      )
    end as new_due_date
  from public.payment_plan pp
  join base b on b.member_id = pp.member_id
)
update public.payment_plan pp
set due_date = calc.new_due_date
from calc
where pp.id = calc.id;

-- ---------------------------------------------------------------------------
-- 3. Contrainte 1..5 échéances
-- ---------------------------------------------------------------------------
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'payment_plan_number_1_5_check'
      and conrelid = 'public.payment_plan'::regclass
  ) then
    alter table public.payment_plan
      add constraint payment_plan_number_1_5_check
      check (number between 1 and 5);
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 4. Nouvelles colonnes de payments
-- ---------------------------------------------------------------------------
alter table public.payments add column if not exists paye_le timestamptz;
alter table public.payments add column if not exists echeance_id uuid;
alter table public.payments add column if not exists mois text;
alter table public.payments add column if not exists statut text;
alter table public.payments add column if not exists annule_le timestamptz;
alter table public.payments add column if not exists annule_par uuid;
alter table public.payments add column if not exists motif_annulation text;

-- Reprise de paye_le : created_at, sinon payment_date à 12:00 Europe/Paris.
update public.payments
set paye_le = coalesce(
  created_at,
  (payment_date + time '12:00') at time zone 'Europe/Paris'
)
where paye_le is null;

alter table public.payments alter column paye_le set default now();
alter table public.payments alter column paye_le set not null;

-- Reprise de echeance_id depuis payment_plan.payment_id.
update public.payments p
set echeance_id = pp.id
from public.payment_plan pp
where pp.payment_id = p.id
  and p.echeance_id is null;

-- Statut par défaut valide sur l'historique existant.
update public.payments
set statut = 'valide'
where statut is null;

alter table public.payments alter column statut set default 'valide';
alter table public.payments alter column statut set not null;

-- ---------------------------------------------------------------------------
-- 5. Contraintes de payments
-- ---------------------------------------------------------------------------
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'payments_statut_check'
      and conrelid = 'public.payments'::regclass
  ) then
    alter table public.payments
      add constraint payments_statut_check
      check (statut in ('valide', 'annule'));
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'payments_mois_check'
      and conrelid = 'public.payments'::regclass
  ) then
    alter table public.payments
      add constraint payments_mois_check
      check (mois is null or mois ~ '^[0-9]{4}-[0-9]{2}$');
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'payments_echeance_id_fkey'
      and conrelid = 'public.payments'::regclass
  ) then
    alter table public.payments
      add constraint payments_echeance_id_fkey
      foreign key (echeance_id) references public.payment_plan(id);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'payments_annule_par_fkey'
      and conrelid = 'public.payments'::regclass
  ) then
    alter table public.payments
      add constraint payments_annule_par_fkey
      foreign key (annule_par) references neon_auth."user"(id);
  end if;
end $$;

-- Le check d'annulation est recréé à chaque passage pour remplacer une
-- éventuelle version antérieure trop permissive (NULL ne doit pas passer).
alter table public.payments
  drop constraint if exists payments_annulation_check;

alter table public.payments
  add constraint payments_annulation_check
  check (
    statut = 'valide'
    or (
      annule_le is not null
      and annule_par is not null
      and motif_annulation is not null
      and length(trim(motif_annulation)) > 0
    )
  );

-- ---------------------------------------------------------------------------
-- 6. RLS payments : plus aucune politique DELETE
--    On conserve payments_select (staff) et on ajoute les 3 politiques admin.
-- ---------------------------------------------------------------------------
drop policy if exists payments_write_admin on public.payments;
drop policy if exists payments_select_admin on public.payments;
drop policy if exists payments_insert_admin on public.payments;
drop policy if exists payments_update_admin on public.payments;

create policy payments_select_admin on public.payments
  for select to authenticated
  using (public.is_admin(auth.uid()));

create policy payments_insert_admin on public.payments
  for insert to authenticated
  with check (public.is_admin(auth.uid()));

create policy payments_update_admin on public.payments
  for update to authenticated
  using (public.is_admin(auth.uid()))
  with check (public.is_admin(auth.uid()));

-- ---------------------------------------------------------------------------
-- 7. Trigger d'immutabilité des paiements
-- ---------------------------------------------------------------------------
create or replace function public.payments_immutable_v2()
returns trigger
language plpgsql
as $$
begin
  if new.member_id is distinct from old.member_id
     or new.amount is distinct from old.amount
     or new.paye_le is distinct from old.paye_le
     or new.echeance_id is distinct from old.echeance_id
     or new.mois is distinct from old.mois then
    raise exception 'Paiement : montant, membre, paye_le, echeance_id et mois sont immuables.';
  end if;

  if old.statut = 'annule' and new.statut = 'valide' then
    raise exception 'Un paiement annulé ne peut pas redevenir valide.';
  end if;

  return new;
end;
$$;

create trigger payments_immutable_v2
before update on public.payments
for each row execute function public.payments_immutable_v2();

-- Aucun paiement ne peut être supprimé, même par un rôle qui contournerait RLS.
create or replace function public.payments_no_delete_v2()
returns trigger
language plpgsql
as $$
begin
  raise exception 'Les paiements ne peuvent pas être supprimés.';
end;
$$;

create trigger payments_no_delete_v2
before delete on public.payments
for each row execute function public.payments_no_delete_v2();

-- ---------------------------------------------------------------------------
-- 8. Trigger de protection des échéances payées
-- ---------------------------------------------------------------------------
create or replace function public.payment_plan_paid_v2()
returns trigger
language plpgsql
as $$
begin
  if exists (
    select 1
    from public.payments p
    where p.echeance_id = old.id
      and p.statut = 'valide'
  ) then
    raise exception 'Une échéance avec un paiement valide ne peut pas être modifiée ni supprimée.';
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

create trigger payment_plan_paid_v2
before update or delete on public.payment_plan
for each row execute function public.payment_plan_paid_v2();

commit;
