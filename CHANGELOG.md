# Histórico de mudanças

Mudanças relevantes do Moto KM. A versão pública fica no `package.json` e segue `MAJOR.MINOR.PATCH`: PATCH para correções compatíveis, MINOR para funcionalidades compatíveis e MAJOR para mudanças incompatíveis (por exemplo, dados antigos que deixam de abrir). O processo de release está no README, em "Versões e releases".

## [Não lançado]

Próxima release sugerida: **1.2.0** (funcionalidades novas, compatíveis com os dados de antes).

### Novo
- **Perfil:** criar conta pede Nome (obrigatório, com espaços e acentos), e-mail e senha; entrar continua só com e-mail e senha. O nome fica no Supabase (`public.profiles`, ligado ao id da conta, cada pessoa só edita o próprio) e o e-mail aparece só em Ajustes → Conta. Ajustes → Conta mostra o nome, com **Editar perfil** (avisa se salvou; se der erro, o nome anterior continua) ou **Completar perfil** para contas antigas sem nome. Na Comunidade você publica com o nome da conta, e mudar o nome atualiza os seus posts antigos; Piloto A e Piloto B ficam só na Área de testes e os posts antigos deles não passam para a sua conta. Antes de usar, rode `supabase/migrations/20261209000000_profiles.sql` no SQL Editor do Supabase.
- Viagem: bateria também em texto ("2 de 5 tracinhos") na tela inicial, no rolê, no resumo, na recarga e na viagem manual. "Ver trajeto" no Último rolê abre o percurso com Início, Fim e trechos estimados, sem pedir localização.
- Mapa: abre sem pedir localização. A localização só é pedida ao tocar em "Minha posição", "Avisar perigo aqui" ou ao iniciar o rolê; se estiver negada, o app oferece abrir os Ajustes do iPhone.
- **Login** (Supabase) com e-mail e senha: criar conta (entra direto, sem confirmar e-mail), entrar e "Esqueci minha senha" com link que abre o app para criar a nova senha. A sessão fica no Keychain do iPhone e é restaurada sem internet antes de qualquer tela: fecha, reabre ou reinicia o iPhone e continua logado. Tokens renovados sozinhos; queda de internet não desloga. "Sair" em Ajustes → Conta. Viagens, recargas e ajustes continuam só no aparelho e não são apagados ao entrar ou sair.
- Comunidade, no estilo do Instagram: topo com "Comunidade", botão "Publicar" compacto e atalho para Mensagens; aviso curto de que os posts de teste ficam só no aparelho. Post com foto usa a foto como capa e mostra abaixo a distância, a duração e "Ver trajeto". Post só com o rolê mostra a miniatura com ruas e a linha verde; tocar abre o trajeto. Sem as ruas (sem internet), a linha e os números continuam visíveis. Toque duplo curte, e o botão de curtir continua lá. Nos seus posts, "⋯" abre as opções (apagar com confirmação). Ao publicar, dá para escolher se o trajeto entra no post.
- Relatório: km do mês em destaque, com viagens e tempo logo abaixo; o histórico vem antes de consumo, autonomia e custo por km. Apagar uma viagem agora fica no menu "⋯" de cada viagem (com "Ver trajeto"), sempre com confirmação.
- Recargas: energia e custo do mês em destaque. Antes de salvar, uma prévia mostra os kWh e o custo e diz de onde vem a estimativa: horas na tomada (com a potência do carregador) ou tracinhos que faltavam. As contas e os registros são os mesmos.
- Ajustes: organizados em Conta, Aparência, Moto, Energia e Backup; "Apagar tudo" ficou separado no fim, com confirmação.
- Ajustes: **Área de testes** com o seletor Piloto A / Piloto B (saiu do topo da Comunidade).
- **Comunidade** (teste local): feed com foto e/ou mapa do trajeto com a distância, publicar com prévia (viagem salva, foto da galeria ou os dois), curtir e descurtir, caixa de entrada e conversa direta. Dois perfis de demonstração (Piloto A e Piloto B, marcados como teste) com seletor para usar o mesmo iPhone como duas pessoas. Tudo fica só no aparelho, num armazenamento separado das viagens; o histórico só vai para o feed quando você publica.
- Ajustes: **Aparência** com Claro, Escuro e Sistema (padrão). Em Sistema, acompanha o aparelho com o app aberto; no iPhone, a barra de status acompanha o tema.
- Ajustes: **Sobre o Moto KM** com a versão (e o build no iPhone) e um botão para copiar ao relatar um problema.
- Visual de painel elétrico nas telas da viagem: "Bora rodar", distância em destaque durante a viagem e resumo "Rolê salvo" com rota, duração, média, bateria e consumo estimado (#8).
- Pausar e retomar a viagem, com o tempo pausado fora do cálculo (#7).
- Autonomia de fábrica (40 km) em Ajustes e "Ainda dá para rodar" durante a viagem (#5).

### Corrigido
- iPhone: o pedido de localização aparecia como "localhost" porque o Mapa usava o GPS da página web ao abrir. Agora usa o GPS nativo do app, e só quando a pessoa pede.
- Telas Rodando e Rolê salvo no tema claro: números e rótulos ficavam claros sobre o fundo claro.
- Rolê salvo: o percurso é enquadrado de novo depois que o mapa ganha o tamanho final, com Início e Fim à vista.
- Mapa no tema escuro (Escuro, ou Sistema com o iPhone escuro): ruas, nomes e pontos de referência legíveis. O estilo escuro pronto da OpenFreeMap deixava as ruas quase da cor do fundo e não tinha pontos de referência; agora o mapa claro é recolorido no app. Controles e balões do mapa no grafite, e trocar o tema com a aba Mapa aberta muda o estilo sem perder o zoom.
- Mapa: a linha do trajeto ganha contorno escuro, para aparecer sobre qualquer rua. Viagens novas mostram as interrupções: depois de uma pausa a linha recomeça sem ligar os pontos, e o trecho sem GPS (somado em linha reta) aparece tracejado.
- Viagem em andamento volta com os pontos já gravados se o app for fechado, e é salva uma vez só (#6).
- A tela da viagem aparece na hora ao tocar em iniciar (#3).
- A lista de viagens mostra a hora de chegada em vez do tempo em movimento com cara de horário (#1).

### Interno
- Login: telas usam só o `AuthStore` (`auth-store.js`, API Auth do Supabase sem biblioteca); chave publishable em `auth-config.js`. Plugin nativo `MotoAuth` no target App guarda a sessão no Keychain, registrado pelo `MotoBridgeViewController`. Esquema `br.motokm.app` para o link de recuperação de senha. Apple e Google ficaram fora desta versão (sem capacidade Sign in with Apple: compila com o Team pessoal grátis).
- Comunidade: as telas usam só o `CommunityStore` (`community-store.js`, IndexedDB `motokm-comunidade`), com funções assíncronas no formato de um banco (perfis, posts, fotos, curtidas, mensagens), para depois trocar por um banco online sem refazer as telas.
- Versão única: `package.json` → `APP_VERSION` no `index.html` e `MARKETING_VERSION` no iOS (`npm run version:sync`); o build falha se divergirem.
- Plugins `@capacitor/app` (versão e build instalados) e `@capacitor/status-bar`.
- App nativo e mapa juntados na `main` (#2); prints de teste removidos (#4).

## [1.1.0] - 2026-11-12

### Novo
- App iOS nativo (Capacitor) com GPS em segundo plano: mede a viagem com a tela bloqueada.
- No site, o trecho em que o GPS ficou parado é estimado em linha reta.
- Mapa com as rotas e avisos de perigo no caminho, com alerta por voz (2026-11-13, sem mudança de versão).

## [1.0.0] - 2026-11-07

### Novo
- Primeira versão do site (PWA): km, bateria em 5 tracinhos, consumo e recargas, com os dados só no aparelho.
