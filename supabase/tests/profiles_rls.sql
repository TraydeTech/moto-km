-- Moto KM: confere que uma conta não consegue editar o perfil de outra.
-- Rode no SQL Editor DEPOIS da migração. Troque os dois e-mails por duas contas de teste já criadas no app.
-- Tudo roda dentro de uma transação desfeita no fim (rollback): nada fica gravado.

begin;

create temp table _t on commit drop as
select (select id from auth.users where email = 'conta-a@exemplo.com') as a,
       (select id from auth.users where email = 'conta-b@exemplo.com') as b;
grant select on _t to authenticated;

-- Age como a conta A (igual ao app, com o token dela)
select set_config('request.jwt.claims', json_build_object('sub', (select a from _t), 'role', 'authenticated')::text, true);
set local role authenticated;

-- 1) A edita o próprio perfil: deve afetar 1 linha
with r as (update public.profiles set display_name = 'Teste A editado' where id = (select a from _t) returning 1)
select 'A edita o próprio' as teste, count(*) as linhas, case when count(*) = 1 then 'OK' else 'FALHOU' end as resultado from r;

-- 2) A tenta editar o perfil de B: deve afetar 0 linhas
with r as (update public.profiles set display_name = 'Invadido' where id = (select b from _t) returning 1)
select 'A edita o de B' as teste, count(*) as linhas, case when count(*) = 0 then 'OK' else 'FALHOU' end as resultado from r;

-- 3) A lê o nome de B (aparece na Comunidade): deve ver 1 linha, sem e-mail
select 'A lê o nome de B' as teste, count(*) as linhas, case when count(*) = 1 then 'OK' else 'FALHOU' end as resultado
from public.profiles where id = (select b from _t);

-- 4) A tenta criar uma linha com o id de B (o upsert do app): deve ser recusado pela RLS
do $$
begin
  insert into public.profiles (id, display_name) values ((select b from _t), 'Invadido')
    on conflict (id) do update set display_name = excluded.display_name;
  raise notice 'FALHOU: A gravou o perfil de B';
exception when insufficient_privilege then
  raise notice 'OK: A não grava o perfil de B (%).', sqlerrm;
end $$;

-- 5) A salva o próprio nome do jeito que o app faz (upsert): deve gravar
insert into public.profiles (id, display_name) values ((select a from _t), 'Ana Luíza Sá')
  on conflict (id) do update set display_name = excluded.display_name;
select 'A salva pelo app (upsert)' as teste, display_name, case when display_name = 'Ana Luíza Sá' then 'OK' else 'FALHOU' end as resultado
from public.profiles where id = (select a from _t);

-- 6) Sem login (chave publishable sem conta): não lê nem grava
reset role;
set local role anon;
do $$
begin
  perform 1 from public.profiles limit 1;
  raise notice 'FALHOU: anônimo leu os perfis';
exception when insufficient_privilege then
  raise notice 'OK: sem login não lê os perfis.';
end $$;

reset role;
rollback;

-- Políticas ativas na tabela (confira que não há outra política liberando update para todos):
select policyname, cmd, roles, qual, with_check from pg_policies where schemaname = 'public' and tablename = 'profiles';
