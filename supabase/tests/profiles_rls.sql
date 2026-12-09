-- Moto KM: confere que uma conta não consegue editar o perfil de outra.
--
-- Rode no SQL Editor DEPOIS da migração (supabase/migrations/20261209000000_profiles.sql).
-- 1) Crie duas contas de teste no app.
-- 2) Troque os dois e-mails logo abaixo (email_a e email_b) pelos e-mails dessas contas.
-- 3) Run. O resultado é uma tabela com OK ou FALHOU em cada linha.
-- Nada fica gravado: cada teste é desfeito logo depois de conferido.

create temp table if not exists rls_resultado (ordem int, teste text, resultado text);
truncate rls_resultado;

do $$
declare
  email_a text := 'conta-a@exemplo.com';   -- ← troque pelo e-mail da conta A
  email_b text := 'conta-b@exemplo.com';   -- ← troque pelo e-mail da conta B
  a uuid; b uuid; n int;
  -- Cada passo termina com raise 'r:<linhas>': isso desfaz o que ele gravou e entrega o resultado.
begin
  select id into a from auth.users where lower(email) = lower(email_a);
  select id into b from auth.users where lower(email) = lower(email_b);
  if a is null or b is null then
    insert into rls_resultado values (0, 'Contas de teste',
      'PARE: não encontrei ' || concat_ws(' nem ', case when a is null then email_a end, case when b is null then email_b end)
      || '. Troque email_a e email_b no topo do script por e-mails de duas contas criadas no app.');
    return;
  end if;
  if a = b then
    insert into rls_resultado values (0, 'Contas de teste', 'PARE: email_a e email_b precisam ser de contas diferentes.');
    return;
  end if;
  insert into rls_resultado values (0, 'Contas de teste', 'OK: ' || email_a || ' (A) e ' || email_b || ' (B)');

  -- 1) A edita o próprio perfil: 1 linha
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
    perform set_config('role', 'authenticated', true);
    update public.profiles set display_name = 'Teste RLS A' where id = a;
    get diagnostics n = row_count;
    raise exception 'r:%', n;
  exception when others then
    insert into rls_resultado values (1, 'A edita o próprio perfil',
      case when sqlerrm = 'r:1' then 'OK' when sqlerrm = 'r:0' then 'FALHOU: A não conseguiu editar o próprio (falta a linha dele em profiles?)' else 'FALHOU: ' || sqlerrm end);
  end;

  -- 2) A tenta editar o perfil de B: 0 linhas
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
    perform set_config('role', 'authenticated', true);
    update public.profiles set display_name = 'Invadido' where id = b;
    get diagnostics n = row_count;
    raise exception 'r:%', n;
  exception when others then
    insert into rls_resultado values (2, 'A não edita o perfil de B',
      case when sqlerrm = 'r:0' then 'OK' when sqlerrm like 'r:%' then 'FALHOU: A editou o perfil de B' else 'FALHOU: ' || sqlerrm end);
  end;

  -- 3) A tenta gravar com o id de B, do jeito que o app grava (upsert): recusado
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
    perform set_config('role', 'authenticated', true);
    insert into public.profiles (id, display_name) values (b, 'Invadido')
      on conflict (id) do update set display_name = excluded.display_name;
    raise exception 'r:1';
  exception when others then
    insert into rls_resultado values (3, 'A não grava o perfil de B pelo app',
      case when sqlstate = '42501' then 'OK (recusado pela RLS)' when sqlerrm = 'r:1' then 'FALHOU: A gravou o perfil de B' else 'FALHOU: ' || sqlerrm end);
  end;

  -- 4) A salva o próprio nome do jeito que o app grava (upsert): grava
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
    perform set_config('role', 'authenticated', true);
    insert into public.profiles (id, display_name) values (a, 'Teste RLS A')
      on conflict (id) do update set display_name = excluded.display_name;
    get diagnostics n = row_count;
    raise exception 'r:%', n;
  exception when others then
    insert into rls_resultado values (4, 'A salva o próprio nome pelo app',
      case when sqlerrm = 'r:1' then 'OK' else 'FALHOU: ' || sqlerrm end);
  end;

  -- 5) A lê o nome de B (aparece na Comunidade): 1 linha
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
    perform set_config('role', 'authenticated', true);
    select count(*) into n from public.profiles where id = b;
    raise exception 'r:%', n;
  exception when others then
    insert into rls_resultado values (5, 'A lê o nome de B',
      case when sqlerrm = 'r:1' then 'OK' when sqlerrm = 'r:0' then 'FALHOU: B não tem linha em profiles ou A não consegue ler' else 'FALHOU: ' || sqlerrm end);
  end;

  -- 6) Sem login (só a chave publishable): não lê
  begin
    perform set_config('request.jwt.claims', '', true);
    perform set_config('role', 'anon', true);
    select count(*) into n from public.profiles;
    raise exception 'r:%', n;
  exception when others then
    insert into rls_resultado values (6, 'Sem login não lê os perfis',
      case when sqlstate = '42501' then 'OK' when sqlerrm = 'r:0' then 'OK (não vê nenhuma linha)' else 'FALHOU: sem login leu ' || replace(sqlerrm, 'r:', '') || ' perfis' end);
  end;

  -- 7) Políticas da tabela: só as da migração (outra política pode liberar edição para todos)
  select count(*) into n from pg_policies where schemaname = 'public' and tablename = 'profiles'
    and policyname not in ('profiles: leitura para quem está logado', 'profiles: cada um cria o próprio', 'profiles: cada um edita o próprio');
  insert into rls_resultado values (7, 'Sem outras políticas na tabela',
    case when n = 0 then 'OK' else 'CONFIRA: há ' || n || ' política(s) a mais: ' ||
      (select string_agg(policyname || ' (' || cmd || ')', ', ') from pg_policies where schemaname = 'public' and tablename = 'profiles'
        and policyname not in ('profiles: leitura para quem está logado', 'profiles: cada um cria o próprio', 'profiles: cada um edita o próprio')) end);
end $$;

select ordem as "#", teste, resultado from rls_resultado order by ordem;
