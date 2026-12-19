-- Application des achats et frais : schéma Supabase
-- À coller dans Supabase > SQL Editor > New query, puis "Run".

-- Listes qui se complètent au fur et à mesure (catégories, personnes, fournisseurs)
create table if not exists public.listes (
  id bigint generated always as identity primary key,
  type text not null check (type in ('categorie', 'personne', 'fournisseur')),
  nom text not null,
  unique (type, nom)
);

-- Dépenses
create table if not exists public.depenses (
  id uuid primary key default gen_random_uuid(),
  date date not null default current_date,
  fournisseur text not null,
  produit text not null,
  categorie text,
  quantite numeric(12,3) not null default 1 check (quantite > 0),
  prix numeric(12,2) not null check (prix >= 0),
  justificatif text not null check (justificatif in ('facture', 'bon', 'note')),
  photo_path text,
  note text,
  effectue_par text,
  demande_par text,
  statut text not null default 'en_attente' check (statut in ('en_attente', 'validee')),
  valide_par text,
  valide_le timestamptz,
  cree_par text,
  cree_le timestamptz not null default now()
);

create index if not exists depenses_date_idx on public.depenses (date desc);
create index if not exists depenses_produit_idx on public.depenses (lower(produit));

-- Sécurité : seuls les utilisateurs connectés (Jawad et la caisse) ont accès.
revoke all on public.listes, public.depenses from anon;
grant select, insert, update, delete on public.listes, public.depenses to authenticated;
grant usage on all sequences in schema public to authenticated;

alter table public.listes enable row level security;
alter table public.depenses enable row level security;

drop policy if exists "connectes listes" on public.listes;
create policy "connectes listes" on public.listes
  for all to authenticated using (true) with check (true);

drop policy if exists "connectes depenses" on public.depenses;
create policy "connectes depenses" on public.depenses
  for all to authenticated using (true) with check (true);

-- Stockage privé des photos de factures et de bons
insert into storage.buckets (id, name, public)
values ('justificatifs', 'justificatifs', false)
on conflict (id) do nothing;

drop policy if exists "connectes justificatifs lecture" on storage.objects;
create policy "connectes justificatifs lecture" on storage.objects
  for select to authenticated using (bucket_id = 'justificatifs');

drop policy if exists "connectes justificatifs ajout" on storage.objects;
create policy "connectes justificatifs ajout" on storage.objects
  for insert to authenticated with check (bucket_id = 'justificatifs');

drop policy if exists "connectes justificatifs suppression" on storage.objects;
create policy "connectes justificatifs suppression" on storage.objects
  for delete to authenticated using (bucket_id = 'justificatifs');

-- Catégories de départ (modifiables ensuite dans l'application)
insert into public.listes (type, nom) values
  ('categorie', 'Produits'),
  ('categorie', 'Plomberie'),
  ('categorie', 'Serrurerie et clés'),
  ('categorie', 'Électricité'),
  ('categorie', 'Entretien et nettoyage'),
  ('categorie', 'Fournitures'),
  ('categorie', 'Divers')
on conflict (type, nom) do nothing;
