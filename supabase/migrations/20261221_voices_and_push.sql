-- Voice recordings for journal notes. Private bucket, one folder per user:
--   voices/<auth.uid()>/<voice_id>.webm
insert into storage.buckets (id, name, public)
values ('voices', 'voices', false)
on conflict (id) do nothing;

drop policy if exists "Voices owner read" on storage.objects;
create policy "Voices owner read"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'voices'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Voices owner write" on storage.objects;
create policy "Voices owner write"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'voices'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Voices owner update" on storage.objects;
create policy "Voices owner update"
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'voices'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Voices owner delete" on storage.objects;
create policy "Voices owner delete"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'voices'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- Web Push subscriptions so reminders can arrive while the app is closed.
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  endpoint text not null unique,
  subscription jsonb not null,
  schedule jsonb,
  updated_at timestamptz not null default now()
);

alter table public.push_subscriptions enable row level security;

drop policy if exists "Push: owner all" on public.push_subscriptions;
create policy "Push: owner all"
  on public.push_subscriptions for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
