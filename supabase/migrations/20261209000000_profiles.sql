-- Moto KM: perfil público (nome de exibição) de cada conta.
--
-- Rode no Supabase: painel do projeto → SQL Editor → New query → cole este arquivo → Run.
-- Pode rodar mais de uma vez. Se já existir uma tabela public.profiles, ela é reaproveitada:
-- só ganha a coluna display_name (e updated_at) se faltar.
--
-- Regras:
--  - Uma linha por conta, com id = id do usuário (auth.users). Apagar a conta apaga o perfil.
--  - Quem está logado pode ler os nomes (aparecem nas publicações da Comunidade).
--  - Cada pessoa só cria e edita a própria linha. Ninguém apaga perfil pelo app.
--  - O e-mail NÃO fica nesta tabela: continua só em auth.users (área privada da conta).

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade
);
alter table public.profiles add column if not exists display_name text;
alter table public.profiles add column if not exists updated_at timestamptz not null default now();

-- Nome: de 1 a 50 caracteres, sem ser só espaços (acentos e espaços no meio são aceitos).
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'profiles_display_name_check' and conrelid = 'public.profiles'::regclass) then
    alter table public.profiles add constraint profiles_display_name_check
      check (display_name is null or char_length(btrim(display_name)) between 1 and 50);
  end if;
end $$;

-- updated_at automático
create or replace function public.profiles_touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists profiles_touch_updated_at on public.profiles;
create trigger profiles_touch_updated_at before update on public.profiles
  for each row execute function public.profiles_touch_updated_at();

-- Segurança por linha (RLS)
alter table public.profiles enable row level security;

drop policy if exists "profiles: leitura para quem está logado" on public.profiles;
create policy "profiles: leitura para quem está logado" on public.profiles
  for select to authenticated using (true);

drop policy if exists "profiles: cada um cria o próprio" on public.profiles;
create policy "profiles: cada um cria o próprio" on public.profiles
  for insert to authenticated with check ((select auth.uid()) = id);

drop policy if exists "profiles: cada um edita o próprio" on public.profiles;
create policy "profiles: cada um edita o próprio" on public.profiles
  for update to authenticated using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

revoke all on public.profiles from anon;
grant select, insert, update on public.profiles to authenticated;

-- Perfil criado junto com a conta, com o nome informado no cadastro do app.
create or replace function public.handle_new_user_profile()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, nullif(left(btrim(regexp_replace(coalesce(new.raw_user_meta_data ->> 'display_name', new.raw_user_meta_data ->> 'full_name', ''), '\s+', ' ', 'g')), 50), ''))
  on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created_profile on auth.users;
create trigger on_auth_user_created_profile after insert on auth.users
  for each row execute function public.handle_new_user_profile();

-- Contas que já existiam: cria a linha (com o nome do cadastro, se houver). Sem nome, o app oferece
-- "Completar perfil". O e-mail nunca é usado como nome.
insert into public.profiles (id, display_name)
select u.id, nullif(left(btrim(regexp_replace(coalesce(u.raw_user_meta_data ->> 'display_name', u.raw_user_meta_data ->> 'full_name', ''), '\s+', ' ', 'g')), 50), '')
from auth.users u
on conflict (id) do update
  set display_name = coalesce(public.profiles.display_name, excluded.display_name);
