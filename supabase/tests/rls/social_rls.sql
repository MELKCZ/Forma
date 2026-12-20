-- RLS smoke verification for Forma EU Social Backend
-- Run against a local/staging Supabase Postgres database inside a rollback transaction.

begin;

-- Setup synthetic auth users (requires service/postgres role)
insert into auth.users (id, email) values
  ('11111111-1111-4111-8111-111111111111', 'alice@example.test'),
  ('22222222-2222-4222-8222-222222222222', 'bob@example.test'),
  ('33333333-3333-4333-8333-333333333333', 'stranger@example.test')
on conflict do nothing;

insert into public.public_profiles (id, handle, display_name, level) values
  ('11111111-1111-4111-8111-111111111111', 'alice_cz', 'Alice', 3),
  ('22222222-2222-4222-8222-222222222222', 'bob_cz', 'Bob', 2),
  ('33333333-3333-4333-8333-333333333333', 'stranger_cz', 'Stranger', 1)
on conflict do nothing;

insert into public.friendships (requester_id, addressee_id, status) values
  ('11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222', 'accepted')
on conflict do nothing;

insert into public.public_workouts (id, author_id, title, day, visibility) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '11111111-1111-4111-8111-111111111111', 'Public Push', '2026-12-19', 'public'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', '11111111-1111-4111-8111-111111111111', 'Friends Pull', '2026-12-19', 'friends')
on conflict do nothing;

-- As Bob (accepted friend), both workouts must be visible
set local role authenticated;
set local request.jwt.claims = '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}';
do $$
declare cnt int;
begin
  select count(*) into cnt from public.public_workouts where author_id = '11111111-1111-4111-8111-111111111111';
  if cnt <> 2 then
    raise exception 'Expected Bob to see 2 workouts, got %', cnt;
  end if;
end $$;

-- As Stranger (not friend), only public workout must be visible
set local request.jwt.claims = '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}';
do $$
declare cnt int;
begin
  select count(*) into cnt from public.public_workouts where author_id = '11111111-1111-4111-8111-111111111111';
  if cnt <> 1 then
    raise exception 'Expected Stranger to see 1 public workout, got %', cnt;
  end if;
end $$;

-- Stranger cannot update Alice's profile
do $$
declare updated_rows int;
begin
  update public.public_profiles set display_name = 'Hacked' where id = '11111111-1111-4111-8111-111111111111';
  get diagnostics updated_rows = row_count;
  if updated_rows <> 0 then
    raise exception 'RLS failed: stranger updated Alice profile';
  end if;
end $$;

rollback;
