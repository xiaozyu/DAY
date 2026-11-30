-- =========================================================
-- OurDays (The Couple replacement) — Supabase schema
-- Paste the whole file into Supabase Dashboard → SQL Editor and run it once
-- (safe to re-run: every object uses if not exists / or replace)
-- =========================================================

-- ---------- Tables ----------
create table if not exists public.couples (
  id           uuid primary key default gen_random_uuid(),
  invite_code  text unique not null,
  title        text not null default '交往的日子',
  start_date   date not null default current_date,
  count_from_one boolean not null default true,      -- true: the start day counts as day 1
  bg_path      text,                                  -- background photo for the home screen
  theme        text not null default 'pink',
  created_by   uuid references auth.users(id) on delete set null,
  created_at   timestamptz not null default now()
);

create table if not exists public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  nickname    text not null default '',
  avatar_path text,
  birthday    date,
  mood        text default 'sun',                    -- sun / cloud / rain / storm / snow / rainbow …
  mood_at     timestamptz,
  couple_id   uuid references public.couples(id) on delete set null,
  created_at  timestamptz not null default now()
);

create table if not exists public.anniversaries (
  id         uuid primary key default gen_random_uuid(),
  couple_id  uuid not null references public.couples(id) on delete cascade,
  title      text not null,
  date       date not null,
  repeat     text not null default 'yearly' check (repeat in ('none','yearly','monthly')),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.stories (
  id         uuid primary key default gen_random_uuid(),
  couple_id  uuid not null references public.couples(id) on delete cascade,
  author_id  uuid references auth.users(id) on delete set null,
  story_date date not null,
  title      text not null default '',
  body       text not null default '',
  mood       text,
  photos     jsonb not null default '[]'::jsonb,      -- ["<couple_id>/s/xxx.jpg", ...] in display order
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists stories_couple_date on public.stories(couple_id, story_date desc);

create table if not exists public.comments (
  id         uuid primary key default gen_random_uuid(),
  story_id   uuid not null references public.stories(id) on delete cascade,
  couple_id  uuid not null references public.couples(id) on delete cascade,
  author_id  uuid references auth.users(id) on delete set null,
  body       text not null,
  created_at timestamptz not null default now()
);
create index if not exists comments_story on public.comments(story_id, created_at);

create table if not exists public.memos (
  id         uuid primary key default gen_random_uuid(),
  couple_id  uuid not null references public.couples(id) on delete cascade,
  author_id  uuid references auth.users(id) on delete set null,
  title      text not null default '',
  body       text not null default '',
  items      jsonb not null default '[]'::jsonb,      -- checklist: [{t:"text", d:false}]
  color      text not null default 'default',
  pinned     boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------- Helper functions ----------
create or replace function public.my_couple_id() returns uuid
language sql stable security definer set search_path = public as $$
  select couple_id from public.profiles where id = auth.uid()
$$;

-- Automatically create a profile when an account signs up
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles(id, nickname)
  values (new.id, coalesce(new.raw_user_meta_data->>'nickname', split_part(new.email,'@',1)))
  on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
for each row execute function public.handle_new_user();

-- Create a shared space → returns the invite code
create or replace function public.create_couple(p_start date default current_date, p_title text default '交往的日子')
returns text language plpgsql security definer set search_path = public as $$
declare v_code text; v_id uuid;
begin
  if (select couple_id from profiles where id = auth.uid()) is not null then
    raise exception 'ALREADY_PAIRED';
  end if;
  loop
    v_code := upper(substr(md5(random()::text || clock_timestamp()::text), 1, 6));
    exit when not exists (select 1 from couples where invite_code = v_code);
  end loop;
  insert into couples(invite_code, start_date, title, created_by)
  values (v_code, p_start, p_title, auth.uid()) returning id into v_id;
  update profiles set couple_id = v_id where id = auth.uid();
  return v_code;
end $$;

-- Enter the partner's invite code to join their space
create or replace function public.join_couple(p_code text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_cnt int; v_mine uuid;
begin
  -- If you're already paired with someone, you can't join another space (if you created your own and are alone in it, you can switch)
  select couple_id into v_mine from profiles where id = auth.uid();
  if v_mine is not null and exists (select 1 from profiles where couple_id = v_mine and id <> auth.uid()) then
    raise exception 'ALREADY_PAIRED';
  end if;
  select id into v_id from couples where invite_code = upper(trim(p_code));
  if v_id is null then raise exception 'CODE_NOT_FOUND'; end if;
  select count(*) into v_cnt from profiles where couple_id = v_id;
  if v_cnt >= 2 then raise exception 'COUPLE_FULL'; end if;
  update profiles set couple_id = v_id where id = auth.uid();
  return v_id;
end $$;

-- Disconnect (the data stays in the couple; whoever is left can still see it)
create or replace function public.leave_couple()
returns void language plpgsql security definer set search_path = public as $$
begin
  update profiles set couple_id = null where id = auth.uid();
end $$;

-- Automatic updated_at
create or replace function public.touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;
drop trigger if exists stories_touch on public.stories;
create trigger stories_touch before update on public.stories for each row execute function public.touch_updated_at();
drop trigger if exists memos_touch on public.memos;
create trigger memos_touch before update on public.memos for each row execute function public.touch_updated_at();

-- ---------- RLS: only the two of you can read and write ----------
alter table public.couples       enable row level security;
alter table public.profiles      enable row level security;
alter table public.anniversaries enable row level security;
alter table public.stories       enable row level security;
alter table public.comments      enable row level security;
alter table public.memos         enable row level security;

drop policy if exists couples_rw on public.couples;
create policy couples_rw on public.couples for all
  using (id = public.my_couple_id()) with check (id = public.my_couple_id());

drop policy if exists profiles_read on public.profiles;
create policy profiles_read on public.profiles for select
  using (id = auth.uid() or (couple_id is not null and couple_id = public.my_couple_id()));
drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles for update
  using (id = auth.uid()) with check (id = auth.uid());

do $$
declare t text;
begin
  foreach t in array array['anniversaries','stories','comments','memos'] loop
    execute format('drop policy if exists %1$s_rw on public.%1$s', t);
    execute format('create policy %1$s_rw on public.%1$s for all using (couple_id = public.my_couple_id()) with check (couple_id = public.my_couple_id())', t);
  end loop;
end $$;

-- profiles.couple_id may only be changed through the RPCs (blocks a user from setting it directly to join someone else's couple)
create or replace function public.guard_profile_couple() returns trigger language plpgsql as $$
begin
  -- When the frontend updates directly, current_user = authenticated → couple_id change is reverted
  -- Inside the security definer RPCs, current_user = postgres → allowed through
  if new.couple_id is distinct from old.couple_id and current_user = 'authenticated' then
    new.couple_id := old.couple_id;
  end if;
  return new;
end $$;
drop trigger if exists profiles_guard on public.profiles;
create trigger profiles_guard before update on public.profiles for each row execute function public.guard_profile_couple();

-- ---------- Realtime (instant updates for both of you) ----------
do $$
begin
  begin alter publication supabase_realtime add table public.stories;  exception when others then null; end;
  begin alter publication supabase_realtime add table public.comments; exception when others then null; end;
  begin alter publication supabase_realtime add table public.memos;    exception when others then null; end;
  begin alter publication supabase_realtime add table public.profiles; exception when others then null; end;
end $$;

-- ---------- Storage: private bucket ----------
insert into storage.buckets (id, name, public)
values ('ourdays', 'ourdays', false)
on conflict (id) do nothing;

-- Path rules:
--   <couple_id>/...      photos for the couple space (stories, background)
--   u/<user_id>/...      personal avatar (readable by you and your partner)
drop policy if exists ourdays_read on storage.objects;
create policy ourdays_read on storage.objects for select to authenticated using (
  bucket_id = 'ourdays' and (
    (storage.foldername(name))[1] = public.my_couple_id()::text
    or ((storage.foldername(name))[1] = 'u' and (
         (storage.foldername(name))[2] = auth.uid()::text
         or (storage.foldername(name))[2] in (select id::text from public.profiles where couple_id = public.my_couple_id())
    ))
  )
);
drop policy if exists ourdays_write on storage.objects;
create policy ourdays_write on storage.objects for insert to authenticated with check (
  bucket_id = 'ourdays' and (
    (storage.foldername(name))[1] = public.my_couple_id()::text
    or ((storage.foldername(name))[1] = 'u' and (storage.foldername(name))[2] = auth.uid()::text)
  )
);
drop policy if exists ourdays_delete on storage.objects;
create policy ourdays_delete on storage.objects for delete to authenticated using (
  bucket_id = 'ourdays' and (
    (storage.foldername(name))[1] = public.my_couple_id()::text
    or ((storage.foldername(name))[1] = 'u' and (storage.foldername(name))[2] = auth.uid()::text)
  )
);
