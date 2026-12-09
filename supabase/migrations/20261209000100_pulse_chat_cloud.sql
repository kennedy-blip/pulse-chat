-- Pulse Chat shared workspace backend (Supabase PostgreSQL + Auth + Realtime + Storage).
-- Apply with: supabase db push
create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default 'Pulse member',
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now()
);

create table if not exists public.workspace_members (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'member' check (role in ('owner','admin','member')),
  joined_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);

create or replace function public.is_workspace_member(target_workspace uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.workspace_members
    where workspace_id = target_workspace and user_id = auth.uid()
  );
$$;

create or replace function public.add_workspace_owner()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  insert into public.workspace_members(workspace_id,user_id,role)
  values (new.id,new.created_by,'owner')
  on conflict (workspace_id,user_id) do nothing;
  return new;
end;
$$;

drop trigger if exists workspaces_add_owner on public.workspaces;
create trigger workspaces_add_owner after insert on public.workspaces
for each row execute function public.add_workspace_owner();

create or replace function public.create_profile_for_user()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  insert into public.profiles(id,display_name)
  values (new.id, coalesce(new.raw_user_meta_data->>'display_name', split_part(new.email,'@',1), 'Pulse member'))
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists auth_user_profile on auth.users;
create trigger auth_user_profile after insert on auth.users
for each row execute function public.create_profile_for_user();

create table if not exists public.channels (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  id text not null check (char_length(id) between 1 and 120),
  name text not null check (char_length(name) between 1 and 120),
  description text not null default '',
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (workspace_id,id)
);

create table if not exists public.messages (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  channel_id text not null,
  id text not null check (char_length(id) between 1 and 160),
  author_id uuid not null references auth.users(id) on delete restrict,
  author_name text not null,
  body text not null check (char_length(body) <= 20000),
  parent_id text,
  reactions jsonb not null default '[]'::jsonb,
  attachments jsonb not null default '[]'::jsonb,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (workspace_id,channel_id,id),
  foreign key (workspace_id,channel_id) references public.channels(workspace_id,id) on delete cascade,
  foreign key (workspace_id,channel_id,parent_id)
    references public.messages(workspace_id,channel_id,id)
    deferrable initially deferred
);

create index if not exists messages_workspace_channel_created
on public.messages(workspace_id,channel_id,created_at);

create table if not exists public.tasks (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  id text not null check (char_length(id) between 1 and 160),
  channel_id text not null,
  source_message_id text,
  title text not null check (char_length(title) between 1 and 20000),
  status text not null default 'To do' check (status in ('To do','Doing','Done')),
  deleted_at timestamptz,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (workspace_id,id),
  foreign key (workspace_id,channel_id) references public.channels(workspace_id,id) on delete cascade
);

alter table public.tasks add column if not exists deleted_at timestamptz;

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth_secret text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
alter table public.workspaces enable row level security;
alter table public.workspace_members enable row level security;
alter table public.channels enable row level security;
alter table public.messages enable row level security;
alter table public.tasks enable row level security;
alter table public.push_subscriptions enable row level security;

drop policy if exists "profiles visible to workspace peers" on public.profiles;
create policy "profiles visible to workspace peers" on public.profiles for select to authenticated
using (id = auth.uid() or exists (
  select 1 from public.workspace_members mine
  join public.workspace_members peer on peer.workspace_id = mine.workspace_id
  where mine.user_id = auth.uid() and peer.user_id = profiles.id
));

drop policy if exists "users update own profile" on public.profiles;
create policy "users update own profile" on public.profiles for update to authenticated
using (id = auth.uid()) with check (id = auth.uid());

drop policy if exists "members read workspaces" on public.workspaces;
create policy "members read workspaces" on public.workspaces for select to authenticated
using (public.is_workspace_member(id));

drop policy if exists "authenticated users create workspaces" on public.workspaces;
create policy "authenticated users create workspaces" on public.workspaces for insert to authenticated
with check (created_by = auth.uid());

drop policy if exists "members read membership" on public.workspace_members;
create policy "members read membership" on public.workspace_members for select to authenticated
using (public.is_workspace_member(workspace_id));

drop policy if exists "members read channels" on public.channels;
create policy "members read channels" on public.channels for select to authenticated
using (public.is_workspace_member(workspace_id));
drop policy if exists "members create channels" on public.channels;
create policy "members create channels" on public.channels for insert to authenticated
with check (public.is_workspace_member(workspace_id) and (created_by is null or created_by = auth.uid()));
drop policy if exists "members update channels" on public.channels;
create policy "members update channels" on public.channels for update to authenticated
using (public.is_workspace_member(workspace_id)) with check (public.is_workspace_member(workspace_id));
drop policy if exists "admins delete channels" on public.channels;
create policy "admins delete channels" on public.channels for delete to authenticated
using (exists(select 1 from public.workspace_members m where m.workspace_id=channels.workspace_id and m.user_id=auth.uid() and m.role in ('owner','admin')));

drop policy if exists "members read messages" on public.messages;
create policy "members read messages" on public.messages for select to authenticated
using (public.is_workspace_member(workspace_id));
drop policy if exists "members send messages as self" on public.messages;
create policy "members send messages as self" on public.messages for insert to authenticated
with check (public.is_workspace_member(workspace_id) and author_id = auth.uid());
drop policy if exists "authors update own messages" on public.messages;
create policy "authors update own messages" on public.messages for update to authenticated
using (public.is_workspace_member(workspace_id) and author_id = auth.uid())
with check (public.is_workspace_member(workspace_id) and author_id = auth.uid());
drop policy if exists "authors delete own messages" on public.messages;
create policy "authors delete own messages" on public.messages for delete to authenticated
using (public.is_workspace_member(workspace_id) and author_id = auth.uid());

drop policy if exists "members read tasks" on public.tasks;
create policy "members read tasks" on public.tasks for select to authenticated
using (public.is_workspace_member(workspace_id));
drop policy if exists "members create own tasks" on public.tasks;
create policy "members create own tasks" on public.tasks for insert to authenticated
with check (public.is_workspace_member(workspace_id) and created_by = auth.uid());
drop policy if exists "members update tasks" on public.tasks;
create policy "members update tasks" on public.tasks for update to authenticated
using (public.is_workspace_member(workspace_id)) with check (public.is_workspace_member(workspace_id));
drop policy if exists "creators delete tasks" on public.tasks;
create policy "creators delete tasks" on public.tasks for delete to authenticated
using (created_by = auth.uid() and public.is_workspace_member(workspace_id));

drop policy if exists "users manage own push subscriptions" on public.push_subscriptions;
create policy "users manage own push subscriptions" on public.push_subscriptions for all to authenticated
using (user_id = auth.uid()) with check (user_id = auth.uid());

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('workspace-files','workspace-files',false,26214400,
  array['image/jpeg','image/png','image/gif','image/webp','application/pdf','text/plain','application/zip','application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'])
on conflict (id) do update set public=false,file_size_limit=26214400,allowed_mime_types=excluded.allowed_mime_types;

drop policy if exists "workspace members read files" on storage.objects;
create policy "workspace members read files" on storage.objects for select to authenticated
using (bucket_id='workspace-files' and public.is_workspace_member(((storage.foldername(name))[1])::uuid));
drop policy if exists "workspace members upload files" on storage.objects;
drop policy if exists "workspace members upload own files" on storage.objects;
create policy "workspace members upload own files" on storage.objects for insert to authenticated
with check (
  bucket_id='workspace-files'
  and public.is_workspace_member(((storage.foldername(name))[1])::uuid)
  and ((storage.foldername(name))[2])::uuid = auth.uid()
);
drop policy if exists "workspace members update files" on storage.objects;
drop policy if exists "file owners update own files" on storage.objects;
create policy "file owners update own files" on storage.objects for update to authenticated
using (
  bucket_id='workspace-files'
  and public.is_workspace_member(((storage.foldername(name))[1])::uuid)
  and ((storage.foldername(name))[2])::uuid = auth.uid()
)
with check (
  bucket_id='workspace-files'
  and public.is_workspace_member(((storage.foldername(name))[1])::uuid)
  and ((storage.foldername(name))[2])::uuid = auth.uid()
);
drop policy if exists "workspace admins delete files" on storage.objects;
drop policy if exists "file owners and workspace admins delete files" on storage.objects;
create policy "file owners and workspace admins delete files" on storage.objects for delete to authenticated
using (
  bucket_id='workspace-files'
  and public.is_workspace_member(((storage.foldername(name))[1])::uuid)
  and (
    ((storage.foldername(name))[2])::uuid = auth.uid()
    or exists (
      select 1 from public.workspace_members m
      where m.workspace_id=((storage.foldername(name))[1])::uuid
        and m.user_id=auth.uid() and m.role in ('owner','admin')
    )
  )
);

do $$
begin
  alter publication supabase_realtime add table public.channels;
exception when duplicate_object then null;
end $$;
do $$
begin
  alter publication supabase_realtime add table public.messages;
exception when duplicate_object then null;
end $$;
do $$
begin
  alter publication supabase_realtime add table public.tasks;
exception when duplicate_object then null;
end $$;
