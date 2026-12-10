-- Parcours+ : collaborative orientation workspaces (synthetic data only)
create table public.workspaces (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null default 'My roadmap' check (char_length(name) <= 80),
  created_at timestamptz not null default now()
);

create table public.workspace_members (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('student','adviser')),
  primary key (workspace_id, user_id)
);
create index on public.workspace_members (user_id);

create table public.strategies (
  workspace_id uuid primary key references public.workspaces(id) on delete cascade,
  dream_school text check (char_length(dream_school) <= 120),
  domain text check (domain in ('com','ing')),
  route_key text check (char_length(route_key) <= 60),
  unavailable_routes text[] not null default '{}' check (cardinality(unavailable_routes) <= 20),
  profile jsonb not null default '{}'::jsonb check (pg_column_size(profile) < 16000),
  updated_by uuid default auth.uid(),
  updated_at timestamptz not null default now()
);

create table public.wishlist_items (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  choice_id text not null check (char_length(choice_id) <= 40),
  name text not null check (char_length(name) <= 200),
  city text check (char_length(city) <= 120),
  programme text check (char_length(programme) <= 300),
  tier text not null check (tier in ('ambitious','aligned','lower-risk','last-resort')),
  url text check (url ~ '^https://' and char_length(url) <= 500),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  unique (workspace_id, choice_id)
);
create index on public.wishlist_items (workspace_id);

create table public.rejection_events (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  route_key text not null check (char_length(route_key) <= 60),
  alternative_key text check (char_length(alternative_key) <= 60),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index on public.rejection_events (workspace_id);

-- Membership check used by every policy (security definer avoids RLS recursion).
create or replace function public.is_member(ws uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.workspace_members m
                 where m.workspace_id = ws and m.user_id = (select auth.uid()));
$$;
revoke all on function public.is_member(uuid) from public, anon;
grant execute on function public.is_member(uuid) to authenticated;

-- Owner automatically becomes the student member; strategy row created.
create or replace function public.on_workspace_created() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.workspace_members (workspace_id, user_id, role) values (new.id, new.owner_id, 'student');
  insert into public.strategies (workspace_id) values (new.id);
  return new;
end $$;
revoke all on function public.on_workspace_created() from public, anon, authenticated;
create trigger workspace_created after insert on public.workspaces
  for each row execute function public.on_workspace_created();

alter table public.workspaces enable row level security;
alter table public.workspace_members enable row level security;
alter table public.strategies enable row level security;
alter table public.wishlist_items enable row level security;
alter table public.rejection_events enable row level security;

revoke all on public.workspaces, public.workspace_members, public.strategies, public.wishlist_items, public.rejection_events from anon;

create policy ws_select on public.workspaces for select to authenticated using (public.is_member(id));
create policy ws_insert on public.workspaces for insert to authenticated with check (owner_id = (select auth.uid()));
create policy ws_update on public.workspaces for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

-- Members can see co-members; membership is granted only by the owner.
create policy wm_select on public.workspace_members for select to authenticated using (public.is_member(workspace_id));
create policy wm_insert on public.workspace_members for insert to authenticated with check (
  exists (select 1 from public.workspaces w where w.id = workspace_id and w.owner_id = (select auth.uid())));
create policy wm_delete on public.workspace_members for delete to authenticated using (
  exists (select 1 from public.workspaces w where w.id = workspace_id and w.owner_id = (select auth.uid())));

create policy st_select on public.strategies for select to authenticated using (public.is_member(workspace_id));
create policy st_update on public.strategies for update to authenticated using (public.is_member(workspace_id)) with check (public.is_member(workspace_id));

create policy wl_select on public.wishlist_items for select to authenticated using (public.is_member(workspace_id));
create policy wl_insert on public.wishlist_items for insert to authenticated with check (public.is_member(workspace_id));
create policy wl_delete on public.wishlist_items for delete to authenticated using (public.is_member(workspace_id));

create policy re_select on public.rejection_events for select to authenticated using (public.is_member(workspace_id));
create policy re_insert on public.rejection_events for insert to authenticated with check (public.is_member(workspace_id));

-- Stamp updated_by/updated_at server-side.
create or replace function public.touch_strategy() returns trigger
language plpgsql set search_path = '' as $$
begin new.updated_at = now(); new.updated_by = auth.uid(); new.workspace_id = old.workspace_id; return new; end $$;
create trigger strategies_touch before update on public.strategies for each row execute function public.touch_strategy();

alter publication supabase_realtime add table public.strategies, public.wishlist_items, public.rejection_events;
