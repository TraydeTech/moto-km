# Moto KM

App para registrar km, bateria (5 tracinhos), consumo e recargas de moto elétrica usando o GPS do celular. Dados ficam só no aparelho.

Existem duas formas de usar:

| | Site (PWA, tela inicial) | App iPhone (nativo) |
|---|---|---|
| GPS com a tela bloqueada | ❌ o iOS pausa; o trecho é estimado em linha reta | ✅ continua medindo, igual ao Strava |
| Instalação | abrir o site no Safari → Compartilhar → Tela de Início | Xcode (Mac) ou TestFlight |

O iPhone **não deixa sites usarem o GPS com a tela bloqueada**. Por isso o Strava é um app nativo. ## Mapa e perigos no caminho

Na aba **Mapa** aparecem as rotas das viagens e os perigos marcados (fio caído, buraco, alagamento, obra, acidente). Para marcar: botão **Avisar perigo aqui** (usa o GPS) ou segurar o dedo no mapa. Durante a viagem o app avisa com voz quando chega a 200 m de um perigo. Por enquanto os avisos ficam só neste aparelho; o compartilhamento entre usuários (com login) vem numa próxima etapa.

O mapa usa OpenFreeMap (grátis, sem chave) com dados do OpenStreetMap e precisa de internet.

## Login (Supabase)

Login com e-mail e senha. O app pede login uma vez e fica conectado (sessão no Keychain do iPhone, renovada sozinha; sem internet continua logado). Os dados do app continuam só no aparelho: entrar ou sair não apaga viagens, recargas nem ajustes.

- **Chave:** em `auth-config.js`, campo `publishableKey`, vai a chave *publishable* (`sb_publishable_...`) de Supabase → Project Settings → API Keys. Nunca a *secret*/service_role.
- **Redirect URL** (Supabase → Authentication → URL Configuration → Redirect URLs): `br.motokm.app://auth/callback`. É para onde volta o link de "Esqueci minha senha" (abra o e-mail no mesmo iPhone).
- O código: `auth-store.js` (sessão, tokens, chamadas ao Supabase) e o plugin nativo `ios/App/App/MotoAuthPlugin.swift` (Keychain).

### Perfil (nome de exibição)

Criar conta pede **Nome**, e-mail e senha; entrar pede só e-mail e senha. O nome fica na tabela `public.profiles` do Supabase (uma linha por conta, `id` = id do usuário) e aparece nas publicações da Comunidade. O e-mail não vai para essa tabela: aparece só em Ajustes → Conta. Em Ajustes → Conta: **Editar perfil** (ou **Completar perfil**, para contas criadas antes, sem nome).

- **Uma vez, no Supabase:** SQL Editor → New query → cole `supabase/migrations/20261209000000_profiles.sql` → Run. Cria a tabela (ou reaproveita uma `profiles` que já exista), as regras de segurança (RLS: quem está logado lê os nomes; cada um cria e edita só o próprio perfil), o gatilho que cria o perfil junto com a conta e as linhas das contas que já existem. Pode rodar de novo sem problema.
- **Conferir a segurança:** `supabase/tests/profiles_rls.sql`, com os e-mails de duas contas de teste. Troque `email_a` e `email_b` no topo e rode. Nada fica gravado; o resultado é uma tabela com OK/FALHOU (A edita o próprio, A não edita nem grava o de B, A lê o nome de B, sem login não lê, nenhuma política extra). Se os e-mails não existirem, ele avisa em vez de dar erro.
- Antes de rodar o SQL, o app continua funcionando: o nome do cadastro fica nos dados da conta e aparece no app, mas "Editar perfil" avisa que o perfil ainda não está configurado no servidor.

## Comunidade (teste local)

Na aba **Comunidade** dá para publicar um rolê (uma viagem do histórico, uma foto da galeria ou os dois), curtir e conversar por mensagem direta. Os posts ainda ficam só neste aparelho (não há servidor da Comunidade). Você publica com o **nome da sua conta**; se mudar o nome em Editar perfil, os seus posts antigos mostram o nome novo. Os perfis de demonstração **Piloto A** e **Piloto B** (marcados como *teste*) ficam só em Ajustes → Área de testes, para testar os dois lados no mesmo iPhone. Posts antigos desses perfis continuam deles: não passam para a sua conta. As viagens só aparecem na Comunidade quando você escolhe publicá-las; o histórico continua separado.

Os dados da Comunidade ficam num IndexedDB próprio (`motokm-comunidade`), fora do backup e do "Apagar tudo" de Ajustes. Para limpar, use Ajustes → Área de testes → Trocar perfil de teste → *Apagar posts, curtidas e mensagens de teste*. As telas só falam com o `CommunityStore` (`community-store.js`); para ligar num banco de dados online, basta criar outra implementação com as mesmas funções.

O app nativo aqui usa o [Capacitor](https://capacitorjs.com) com o plugin `@capacitor-community/background-geolocation`, que liga o modo "localização em segundo plano" do iOS (a seta azul no topo da tela).

## Gerar o app do iPhone

Precisa de um Mac com Xcode 16+ e uma conta Apple (a grátis instala no seu iPhone por 7 dias; a de desenvolvedor, US$ 99/ano, permite TestFlight e não expira).

```bash
npm install
npm run ios:sync
npm run ios:open
```

No Xcode: selecione o projeto **App** → *Signing & Capabilities* → escolha seu *Team* (troque o *Bundle Identifier* `br.motokm.app` se o Xcode reclamar), conecte o iPhone e aperte ▶︎.

Na primeira viagem, aceite o acesso à localização. Depois disso pode bloquear a tela.

Sempre que mudar o `index.html`, rode `npm run ios:sync` de novo. Quando o `package.json` ganhar plugins novos, rode `npm install` antes.

Sem Mac: dá para compilar na nuvem com serviços como Codemagic ou Ionic Appflow, usando a pasta `ios/`.

## Versões e releases

A versão pública fica no `package.json` (`MAJOR.MINOR.PATCH`) e aparece em **Ajustes → Sobre o Moto KM**. No iPhone aparece também o número do build, por exemplo `1.2.0 (3)`. O histórico está no [CHANGELOG.md](CHANGELOG.md).

- **PATCH** (1.2.0 → 1.2.1): correções compatíveis.
- **MINOR** (1.2.0 → 1.3.0): funcionalidades novas compatíveis.
- **MAJOR** (1.2.0 → 2.0.0): mudanças incompatíveis, como dados antigos que deixam de abrir.

O `npm run build:www` (e portanto o `npm run ios:sync`) para com erro se a versão do `package.json`, a `APP_VERSION` do `index.html` e a `MARKETING_VERSION` do iOS forem diferentes.

### Publicar uma versão

1. Mude a versão. Este comando atualiza o `package.json`, o `index.html` e o iOS de uma vez (troque `minor` por `patch` ou `major`):

   ```bash
   npm version minor --no-git-tag-version
   ```

2. No `CHANGELOG.md`, troque `## [Não lançado]` por `## [1.2.0] - AAAA-MM-DD` e abra uma seção `## [Não lançado]` vazia em cima.
3. Antes de cada build enviado para distribuição (TestFlight ou App Store), some 1 no build do iOS:

   ```bash
   npm run ios:build-number
   ```

4. Confira tudo:

   ```bash
   npm run release:check
   ```

5. Faça o commit, junte na `main` e, no commit aprovado, crie a tag e a release do GitHub (por exemplo `v1.2.0`). Nas notas da release, liste os builds distribuídos, como `1.2.0 (3) — TestFlight`.

Para testar no seu iPhone pelo cabo não precisa mudar a versão nem o build.
