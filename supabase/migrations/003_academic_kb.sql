-- Parcours+ AIE v2 : base de connaissances académique (migration 003).
-- NON APPLIQUÉE à un projet distant : à relire puis appliquer par le propriétaire (supabase db push / SQL editor).
-- Additive uniquement (create ... if not exists) ; aucune donnée personnelle ; écritures réservées au service role.
-- Lecture publique : uniquement les lignes VERIFIED (sources : officielles). Tables internes (jobs, logs, pistes, vérifications) : aucune lecture publique.
-- Retour arrière : voir le bloc commenté en fin de fichier.


create table if not exists public.sources (
  id text primary key check (id ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  url text not null check (char_length(url) <= 2000),
  title text not null check (char_length(title) <= 300),
  publisher text not null,
  kind text not null check (kind in ('official_institution','official_state','official_competition','open_data','regulation','community','press')),
  official boolean not null default false,
  accessed date,
  academic_year text,
  excerpt text check (char_length(excerpt) <= 300),
  licence text,
  current_sha256 text,
  status text not null default 'DISCOVERED' check (status in ('VERIFIED','DISCOVERED','OUTDATED','CONFLICTING','UNVERIFIED')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.source_versions (
  id bigint generated always as identity primary key,
  source_id text not null references public.sources(id) on delete cascade,
  content_sha256 text not null,
  fetched_at timestamptz not null default now(),
  http_etag text,
  bytes bigint check (bytes >= 0),
  changed boolean not null default true,
  unique (source_id, content_sha256)
);

create table if not exists public.institutions (
  id text primary key check (id ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text not null,
  kind text not null check (kind in ('ecole_commerce','ecole_ingenieur','universite','ens','iep','grand_etablissement','etranger','autre')),
  country text not null default 'FR',
  city text,
  website text,
  uai text check (uai is null or uai ~ '^[0-9]{7}[A-Z]$'),
  paysage_id text,
  aliases text[] not null default '{}',
  source_id text references public.sources(id),
  status text not null default 'DISCOVERED' check (status in ('VERIFIED','DISCOVERED','OUTDATED','CONFLICTING','UNVERIFIED')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.academic_levels (
  id text primary key check (id in ('terminale','bac+1','bac+2','bac+3','bac+4','bac+5')),
  rank smallint not null unique,
  label text not null,
  status text not null default 'STRUCTURAL' check (status in ('VERIFIED','STRUCTURAL','DISCOVERED','OUTDATED','CONFLICTING','UNVERIFIED')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.programmes (
  id text primary key check (id ~ '^[a-z0-9:+-]+$'),
  institution_id text references public.institutions(id),
  name text not null,
  entry_level text,
  parcoursup_type text,
  source_id text references public.sources(id),
  status text not null default 'DISCOVERED' check (status in ('VERIFIED','DISCOVERED','OUTDATED','CONFLICTING','UNVERIFIED')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.degrees (
  id text primary key check (id ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text not null,
  level_id text references public.academic_levels(id),
  rncp_code text,
  grade text,
  source_id text references public.sources(id),
  status text not null default 'DISCOVERED' check (status in ('VERIFIED','DISCOVERED','OUTDATED','CONFLICTING','UNVERIFIED')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.admission_pathways (
  id text primary key check (id ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  discipline text not null,
  type text not null,
  title text not null,
  summary text,
  from_level text,
  from_requirement text,
  institution_id text references public.institutions(id),
  programme text,
  entry_level text,
  academic_year text not null,
  provenance text check (provenance in ('official_site','open_data','community_lead','search')),
  lead_source_id text references public.sources(id),
  last_verified date,
  cost_text text,
  cost_source_id text references public.sources(id),
  history jsonb not null default '[]'::jsonb check (pg_column_size(history) < 65000),
  status text not null default 'DISCOVERED' check (status in ('VERIFIED','DISCOVERED','OUTDATED','CONFLICTING','UNVERIFIED')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status <> 'VERIFIED' or last_verified is not null)
);

create table if not exists public.eligibility_requirements (
  id bigint generated always as identity primary key,
  pathway_id text not null references public.admission_pathways(id) on delete cascade,
  kind text not null default 'eligibility' check (kind in ('eligibility','procedure','date')),
  text text not null check (char_length(text) <= 1000),
  label text,
  date date,
  source_id text not null references public.sources(id),
  status text not null default 'DISCOVERED' check (status in ('VERIFIED','DISCOVERED','OUTDATED','CONFLICTING','UNVERIFIED')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.competitions (
  id text primary key check (id ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text not null,
  institution_id text references public.institutions(id),
  pathway_id text references public.admission_pathways(id),
  academic_year text,
  registration_start date,
  registration_end date,
  source_id text references public.sources(id),
  status text not null default 'DISCOVERED' check (status in ('VERIFIED','DISCOVERED','OUTDATED','CONFLICTING','UNVERIFIED')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.application_rules (
  id text primary key check (id ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  campaign smallint not null,
  category text not null,
  title text not null,
  text text not null,
  value numeric,
  unit text,
  applies_to text not null default 'tous',
  date date,
  date_end date,
  source_id text references public.sources(id),
  locator text,
  version integer not null default 1,
  status text not null default 'DISCOVERED' check (status in ('VERIFIED','DISCOVERED','OUTDATED','CONFLICTING','UNVERIFIED')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status <> 'VERIFIED' or source_id is not null)
);

create table if not exists public.application_rule_versions (
  id bigint generated always as identity primary key,
  rule_id text not null references public.application_rules(id) on delete cascade,
  version integer not null,
  snapshot jsonb not null check (pg_column_size(snapshot) < 65000),
  recorded_at timestamptz not null default now(),
  unique (rule_id, version)
);

create table if not exists public.pathway_edges (
  id text primary key,
  from_node text not null,
  to_node text not null,
  kind text not null check (kind in ('opportunity','parcoursup','progression','part_of')),
  opportunity_id text references public.admission_pathways(id) on delete cascade,
  academic_year text,
  freshness text check (freshness in ('current','reconfirm','not_verified')),
  freshness_note text,
  source_ids text[] not null default '{}',
  status text not null default 'UNVERIFIED' check (status in ('VERIFIED','STRUCTURAL','DISCOVERED','OUTDATED','CONFLICTING','UNVERIFIED')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.admission_statistics (
  id bigint generated always as identity primary key,
  institution_id text references public.institutions(id),
  formation_code text,
  session smallint not null,
  metric text not null,
  value numeric,
  unit text,
  source_id text not null references public.sources(id),
  note text,
  status text not null default 'DISCOVERED' check (status in ('VERIFIED','DISCOVERED','OUTDATED','CONFLICTING','UNVERIFIED')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (formation_code, session, metric)
);

create table if not exists public.scholarships (
  id text primary key check (id ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text not null,
  provider text,
  academic_year text,
  criteria text,
  amount_text text,
  source_id text references public.sources(id),
  status text not null default 'DISCOVERED' check (status in ('VERIFIED','DISCOVERED','OUTDATED','CONFLICTING','UNVERIFIED')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.discovered_opportunities (
  id bigint generated always as identity primary key,
  title text not null check (char_length(title) <= 300),
  summary text check (char_length(summary) <= 1000),
  lead_source_id text references public.sources(id),
  state text not null default 'DISCOVERED' check (state in ('DISCOVERED','UNVERIFIED','REJECTED','PROMOTED')),
  promoted_pathway_id text references public.admission_pathways(id),
    created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.verification_records (
  id bigint generated always as identity primary key,
  subject_table text not null,
  subject_id text not null,
  outcome text not null check (outcome in ('VERIFIED','CONFLICTING','OUTDATED','UNVERIFIED')),
  source_id text references public.sources(id),
  note text check (char_length(note) <= 1000),
  verified_at timestamptz not null default now()
);

create table if not exists public.research_jobs (
  id text primary key,
  kind text not null,
  status text not null check (status in ('PENDING','RUNNING','COMPLETED','FAILED','BLOCKED','VERIFIED')),
  params jsonb not null default '{}'::jsonb check (pg_column_size(params) < 16000),
  attempts smallint not null default 0,
  last_error text,
    created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.ingestion_logs (
  id bigint generated always as identity primary key,
  job_id text references public.research_jobs(id) on delete set null,
  at timestamptz not null default now(),
  event text not null,
  detail jsonb not null default '{}'::jsonb check (pg_column_size(detail) < 16000)
);

create index if not exists institutions_uai_idx on public.institutions (uai) where uai is not null;
create index if not exists institutions_status_idx on public.institutions (status);
create index if not exists programmes_institution_idx on public.programmes (institution_id);
create index if not exists admission_pathways_institution_idx on public.admission_pathways (institution_id);
create index if not exists admission_pathways_discipline_idx on public.admission_pathways (discipline, status);
create index if not exists eligibility_pathway_idx on public.eligibility_requirements (pathway_id);
create index if not exists pathway_edges_from_idx on public.pathway_edges (from_node);
create index if not exists pathway_edges_to_idx on public.pathway_edges (to_node);
create index if not exists admission_statistics_formation_idx on public.admission_statistics (formation_code, session);
create index if not exists source_versions_source_idx on public.source_versions (source_id, fetched_at desc);
create index if not exists application_rules_campaign_idx on public.application_rules (campaign, category);
create index if not exists ingestion_logs_job_idx on public.ingestion_logs (job_id, at desc);
create index if not exists research_jobs_status_idx on public.research_jobs (status);

-- Historique des règles : chaque modification d'une règle archive la version précédente.
create or replace function public.archive_application_rule() returns trigger
language plpgsql set search_path = public as $$
begin
  insert into public.application_rule_versions (rule_id, version, snapshot) values (old.id, old.version, to_jsonb(old))
  on conflict (rule_id, version) do nothing;
  new.version := old.version + 1;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists application_rules_archive on public.application_rules;
create trigger application_rules_archive before update on public.application_rules
  for each row when (old.* is distinct from new.*) execute function public.archive_application_rule();
revoke all on function public.archive_application_rule() from public, anon, authenticated;


-- RLS : activée partout ; aucune politique d'écriture (le service role contourne RLS) ; privilèges d'écriture retirés.

alter table public.sources enable row level security;

revoke all on public.sources from anon, authenticated;

alter table public.source_versions enable row level security;

revoke all on public.source_versions from anon, authenticated;

alter table public.institutions enable row level security;

revoke all on public.institutions from anon, authenticated;

alter table public.academic_levels enable row level security;

revoke all on public.academic_levels from anon, authenticated;

alter table public.programmes enable row level security;

revoke all on public.programmes from anon, authenticated;

alter table public.degrees enable row level security;

revoke all on public.degrees from anon, authenticated;

alter table public.admission_pathways enable row level security;

revoke all on public.admission_pathways from anon, authenticated;

alter table public.eligibility_requirements enable row level security;

revoke all on public.eligibility_requirements from anon, authenticated;

alter table public.competitions enable row level security;

revoke all on public.competitions from anon, authenticated;

alter table public.application_rules enable row level security;

revoke all on public.application_rules from anon, authenticated;

alter table public.application_rule_versions enable row level security;

revoke all on public.application_rule_versions from anon, authenticated;

alter table public.pathway_edges enable row level security;

revoke all on public.pathway_edges from anon, authenticated;

alter table public.admission_statistics enable row level security;

revoke all on public.admission_statistics from anon, authenticated;

alter table public.scholarships enable row level security;

revoke all on public.scholarships from anon, authenticated;

alter table public.discovered_opportunities enable row level security;

revoke all on public.discovered_opportunities from anon, authenticated;

alter table public.verification_records enable row level security;

revoke all on public.verification_records from anon, authenticated;

alter table public.research_jobs enable row level security;

revoke all on public.research_jobs from anon, authenticated;

alter table public.ingestion_logs enable row level security;

revoke all on public.ingestion_logs from anon, authenticated;

grant select on public.sources to anon, authenticated;

drop policy if exists sources_public_read on public.sources;
create policy sources_public_read on public.sources for select to anon, authenticated using (official and status = 'VERIFIED');

grant select on public.institutions to anon, authenticated;

drop policy if exists institutions_public_read on public.institutions;
create policy institutions_public_read on public.institutions for select to anon, authenticated using (status = 'VERIFIED');

grant select on public.academic_levels to anon, authenticated;

drop policy if exists academic_levels_public_read on public.academic_levels;
create policy academic_levels_public_read on public.academic_levels for select to anon, authenticated using (status = 'VERIFIED');

grant select on public.programmes to anon, authenticated;

drop policy if exists programmes_public_read on public.programmes;
create policy programmes_public_read on public.programmes for select to anon, authenticated using (status = 'VERIFIED');

grant select on public.degrees to anon, authenticated;

drop policy if exists degrees_public_read on public.degrees;
create policy degrees_public_read on public.degrees for select to anon, authenticated using (status = 'VERIFIED');

grant select on public.admission_pathways to anon, authenticated;

drop policy if exists admission_pathways_public_read on public.admission_pathways;
create policy admission_pathways_public_read on public.admission_pathways for select to anon, authenticated using (status = 'VERIFIED');

grant select on public.eligibility_requirements to anon, authenticated;

drop policy if exists eligibility_requirements_public_read on public.eligibility_requirements;
create policy eligibility_requirements_public_read on public.eligibility_requirements for select to anon, authenticated using (status = 'VERIFIED');

grant select on public.competitions to anon, authenticated;

drop policy if exists competitions_public_read on public.competitions;
create policy competitions_public_read on public.competitions for select to anon, authenticated using (status = 'VERIFIED');

grant select on public.application_rules to anon, authenticated;

drop policy if exists application_rules_public_read on public.application_rules;
create policy application_rules_public_read on public.application_rules for select to anon, authenticated using (status = 'VERIFIED');

grant select on public.application_rule_versions to anon, authenticated;

drop policy if exists application_rule_versions_public_read on public.application_rule_versions;
create policy application_rule_versions_public_read on public.application_rule_versions for select to anon, authenticated using (exists (select 1 from public.application_rules r where r.id = rule_id and r.status = 'VERIFIED'));

grant select on public.pathway_edges to anon, authenticated;


grant select on public.admission_statistics to anon, authenticated;

drop policy if exists admission_statistics_public_read on public.admission_statistics;
create policy admission_statistics_public_read on public.admission_statistics for select to anon, authenticated using (status = 'VERIFIED');

grant select on public.scholarships to anon, authenticated;

drop policy if exists scholarships_public_read on public.scholarships;
create policy scholarships_public_read on public.scholarships for select to anon, authenticated using (status = 'VERIFIED');

-- Les arêtes structurelles (progression d'un niveau à l'autre) sont lisibles aussi.

drop policy if exists pathway_edges_public_read on public.pathway_edges;
create policy pathway_edges_public_read on public.pathway_edges for select to anon, authenticated using (status in ('VERIFIED','STRUCTURAL'));


-- Retour arrière (à exécuter manuellement si besoin) :
-- drop table if exists public.ingestion_logs, public.research_jobs, public.verification_records, public.discovered_opportunities, public.scholarships, public.admission_statistics, public.pathway_edges, public.application_rule_versions, public.application_rules, public.competitions, public.eligibility_requirements, public.admission_pathways, public.degrees, public.programmes, public.academic_levels, public.institutions, public.source_versions, public.sources cascade;
-- drop function if exists public.archive_application_rule();
