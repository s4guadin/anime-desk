# anime-desk

Catálogo e player de anime no estilo de site de streaming, com um provedor só:
o **AnimeFire** (`animefire.one`). Home com destaques e fileiras, busca com
filtros, página do anime com temporadas e episódios organizados, player HLS no
navegador, favoritos e "continuar assistindo" (salvos no próprio navegador) e
comentários por anime. Tem também a aba **Mangás**, com dois hosts: o catálogo
público do **Nexus** (`nexusmangas.com`) e o **Manga Livre**
(`mangalivre.blog`) — busca, filtros, ficha da obra e leitor de capítulos
(páginas webp em leitura vertical, ou texto em novels), com um botão de **olho
NSFW** ao lado do **Buscar** (ativo por padrão) que esconde as obras adultas —
desligado, elas aparecem. E o **Perfil** (nome + senha):
cria perfil, entra, mantém a
sessão salva no navegador e, se a senha for perdida, manda a pessoa para o
Discord do site.

## Stack

- Node.js 20+ (ESM)
- Express
- API do AnimeFire (`api.animefire.one`): home, catálogo, busca, ficha,
  temporadas, episódios e streams HLS
- hls.js no navegador (servido pelo próprio app em `/vendor/hls.min.js`)
- Proxy HLS no servidor: o CDN de vídeo só aceita a origem do AnimeFire, então
  playlists e segmentos passam por `/api/animefire/hls/…`
- `shared/animefire-core.js`: cliente, normalização e regras do proxy
  compartilhados entre o servidor Node (`src/animefire.js`) e o Cloudflare
  Worker (`worker/worker.js`) — uma implementação só
- `shared/comments.js`: validação das regras de comentário, usada pelos dois
  backends; no Worker os comentários ficam num KV (`COMMENTS`), no Node em
  `data/comments.json`
- `shared/nexus-core.js`: provedor de mangás (PostgREST do Supabase do Nexus +
  edge function `read-chapter`), compartilhado entre o Node (`src/nexus.js`) e o
  Worker (`worker/worker.js`)
- `shared/mangalivre-core.js`: host de mangás Manga Livre (REST do WordPress +
  HTML da ficha/capítulo de `mangalivre.blog`), compartilhado entre o Node
  (`src/mangalivre.js`) e o Worker (`worker/worker.js`)
- `shared/accounts.js`: regras de conta (nome, senha, PBKDF2-SHA256, token de
  sessão), usadas pelo Node (`src/accounts.js`, `data/accounts.json`) e pelo
  Worker (KV `ACCOUNTS`; sem ele, cai no KV `COMMENTS`)
- `tests/` com `node --test` (sem dependências): núcleos, Worker, comentários,
  contas, mangás e `public/library.js`

## Instalação

```bash
npm install
npm start
```

Abre em `http://localhost:3000`.

Variáveis de ambiente:

| Variável        | Padrão                      | Uso                                     |
|-----------------|-----------------------------|-----------------------------------------|
| `PORT`          | `3000`                      | Porta HTTP                              |
| `ANIMEFIRE_API` | `https://api.animefire.one` | Base da API do provedor                 |
| `ANIMEFIRE_SITE`| `https://animefire.one`     | Origem enviada ao CDN nos cabeçalhos    |
| `NEXUS_SUPABASE`| `https://supabase.nexusmangas.com` | Base do Supabase do Nexus (mangás) |
| `NEXUS_ASSETS`  | `https://assets.nexusmangas.com`   | CDN de capas e páginas de mangá |
| `NEXUS_ANON_KEY`| chave anônima pública do Nexus     | Enviada no `apikey`/`Authorization` |
| `MANGALIVRE_SITE` | `https://mangalivre.blog`        | Base do site do host Manga Livre (mangás) |
| `ANIME_DESK_DISCORD` | vazio no local        | Convite do Discord do site; vira `window.ANIME_DESK_DISCORD` no build de Pages (usado no "Esqueci minha senha") |

## Background

- `public/bg.svg`: cena noturna original em SVG (céu, estrelas, aurora, lua,
  colinas, torii, skyline com janelas acesas e uma mesa com monitor/abajur),
  usada em `#site-bg` fixo atrás do conteúdo (1500×1000, `slice`).
- `#site-bg` em `index.html` + CSS em `style.css`: `bg.svg` em `cover` com
  gradientes de marca por cima, três auroras desfocadas (`bg-aurora a1/a2/a3`)
  com deriva lenta de 26–40 s, screentone de pontos, vinheta e degradê escuro
  na base. `prefers-reduced-motion` desliga a animação (regra global já
  existente). Sem JS envolvido; o `body` fica só com a cor `--bg`.

## Home

- **Hero** com os destaques do AnimeFire (backdrop, título, ano, status, áudio
  e sinopse), troca automática a cada 9s com **crossfade suave de 0,9s**
  (todos os slides ficam no DOM; o ativo aparece e o conteúdo sobe leve),
  botões **Ver episódios** e **Assistir ep. 1**, setas **‹ / ›** no canto
  superior direito para trocar quando quiser (teclas ← e → também; a troca
  manual reinicia o timer, e o autoplay pausa com o player aberto) e
  marcadores para pular de destaque.
- **Continuar assistindo**: única fileira local da home (não vem da API), só
  com os animes em andamento — capa, episódio, barra de progresso e **✕**
  para remover; clicar abre o episódio e retoma do minuto salvo. Favoritos
  não aparecem na home: vivem só na aba **♥ Minha lista**.
- **Barra de gêneros**: os 24 gêneros do catálogo (Ação, Aventura, Comédia…)
  abrem o catálogo já filtrado; **Todos** abre o catálogo completo.
- **Fileiras** vindas dos carrosséis do AnimeFire: Novos episódios, Novos
  animes dublados, Mais curtidos, Em breve, Melhores em lançamento, Top 10 da
  semana, Novidades e as fileiras temáticas (`tag-demons`, `tag-school`,
  `tag-martial-arts`, `tag-swordplay`, `tag-love-triangle`, `tag-politics`,
  `tag-war`, `tag-witch`, `tag-robots`, `tag-post-apocalyptic`, `tag-vampire`,
  `tag-idol`, `tag-animals`, `tag-guns`).
- **Fileiras por década**: Animes dos anos 2000, Animes dos anos 2010,
  Animes dos anos 90, Animes dos anos 80 e Clássicos dos anos 60 e 70. A API
  não filtra por ano, então o catálogo é varrido por
  `scripts/build-decades.mjs` (`npm run decades`), que grava
  `shared/decades-data.js` (40/40/36/36/20 títulos: mais curtidos primeiro,
  depois atividade mais recente). O snapshot atual é de `DECADES_SNAPSHOT_AT`.
- **Filmes**: fileira com `/animes/filmes` (longas de anime, 30 por página).
- **Novos episódios** mostra cartões de episódio (`EP 9`) e abre direto no
  player do episódio, na temporada certa.
- Cartões de anime abrem a página do anime; o coração no canto do cartão
  (♡/♥) favorita ou desfavorita sem sair da fileira.

## Favoritos e continuar assistindo

Tudo mora no `localStorage` do navegador (`public/library.js`, exposto como
`window.AnimeDeskLibrary`). Não há conta nem escrita no servidor.

- **Aba Minha lista** (botão **♥ Minha lista** no topo): tela separada com
  **Continuar assistindo** e **Favoritos** (a única fileira de favoritos do
  site), contadores e estados vazios.
- **Favoritar**: coração no cartão de anime (fileiras, catálogo, busca,
  favoritos e Minha lista) ou botão **♡ Favoritar / ♥ Nos favoritos** na
  página do anime. Desfavoritar é clicar no coração de novo. Guarda
  `{ id, title, cover, year, status, audio, addedAt }`; até 200 itens, mais
  recente primeiro.
- **Remover de continuar assistindo**: botão **✕** no canto do cartão (na
  fileira da home e na aba Minha lista) chama `clearProgress(animeId)`; o
  anime some da lista na hora e o progresso daquele anime é apagado.
- **Progresso**: um registro por anime em `anime-desk-progress`
  (`{ animeId, animeTitle, cover, episodeId, season, number, episodeTitle,
  audio, currentTime, duration, updatedAt }`), até 60 animes.
  - Gravado a cada ~4s de reprodução, ao pausar, fechar o player, trocar de
    episódio/faixa, ao esconder a aba e ao terminar.
  - Ao abrir um episódio com progresso salvo, o player retoma do tempo salvo
    (mínimo de 10s assistidos, ignorado nos últimos 5s antes do fim) e mantém
    a faixa de áudio salva quando ela está online.
  - Ao terminar um episódio com `nextEpisode`, o registro passa a apontar para
    o próximo episódio; no último episódio, o registro é removido.
  - Página do anime: botão **Continuar EP N · NN%**, barra de progresso nos
    cartões de episódio e `%` no rótulo do episódio.
  - Home: fileira **Continuar assistindo** com barra e percentual (favoritos
    ficam na aba Minha lista).
- Storage corrompido, cheio ou indisponível (modo privado) é tratado como
  lista vazia; nenhuma função lança.

## Mangás

Aba **Mangás** (botão no topo, entre a busca e **♥ Minha lista**). Há **dois
hosts** no seletor **Host**, no começo da barra de filtros: **Nexus** (padrão)
e **Manga Livre**; a escolha fica em `localStorage["anime-desk-manga-host"]`.
Os dados vêm do catálogo público do Nexus via Supabase (`/rest/v1/works`,
`/chapters`, `/genres`, `/themes`, `/formats`, RPC
`get_chapter_counts_by_work`) e do leitor da edge function `read-chapter` — ou
do site do Manga Livre — sempre do lado do servidor (Node/Worker), com cache em
memória de 5 minutos. Capas e páginas ficam em
`https://assets.nexusmangas.com` (Nexus) ou no próprio `mangalivre.blog` /
CDN dele (Manga Livre).

### Host Manga Livre (`mangalivre.blog`)

- **Catálogo**: `GET /api/manga?host=mangalivre` lê a REST pública do WordPress
  (`/wp-json/wp/v2/manga`, páginas de 100 em paralelo, cacheadas por 5 min) e
  aplica busca por título, gênero, tipo, ordenação (`Mais recentes`/`Título
  A-Z`) e página em cima do catálogo em cache — total e páginas ficam exatos
  já com o filtro NSFW. Capas vêm de `/wp-json/wp/v2/media?include=…` (obras sem
  `featured_media` usam a imagem `no-cover.jpg` do site).
- **Gêneros**: os nomes saem dos termos `genre-*` do WordPress (os 50 mais
  frequentes no seletor; os demais continuam aceitos por nome/slug na query).
  O seletor de gênero/tipo/status é limpo ao trocar de host.
- **Ficha** (`work`): `GET /manga/{slug}/` do site — título, capa, sinopse
  (`synopsis-content`), status (`Em Andamento` → `RELEASING`, `Concluído` →
  `COMPLETED`, `Hiato`/`Cancelado`), tags (`manga-tag`, sem as numéricas) e a
  lista completa de capítulos (`chapter-link` + `chapter-number`, com o
  `Capítulo N: Título` separado em número e título; a data relativa vira o
  subtítulo quando não há título).
- **Leitor** (`chapter`): `GET /capitulo/{slug}/` do site — páginas são as
  `img.chapter-image` na ordem (respeitando `data-src` quando o `src` é
  placeholder), a lista de capítulos sai da barra lateral
  (`reader-sidebar__popup-item`) e os vizinhos do `var NAV = {prev,next}`.
  O id do capítulo é o slug do site (pode fugir do padrão
  `…-capitulo-N`, ex.: `gachiakuta-nivel`).
- **Ids**: tudo do Manga Livre carrega o prefixo `ml:` — obra `ml:<id>`,
  slug `ml:<slug>`, capítulo `ml:<slug-do-capitulo>`. O roteador decide o host
  pelo prefixo em `/api/manga/work/:ref` e `/api/manga/chapter/:id`; no
  catálogo o host vem em `?host=mangalivre`.
- **Limites conhecidos**: o catálogo público do WordPress não traz status por
  obra nem quantidade de capítulos, então o filtro de **status** é ignorado e
  os cartões não mostram contagem de capítulos (o status aparece na ficha);
  `Melhor avaliados` cai em `Mais recentes`; tipo diferente de `Mangá` devolve
  vazio (o site só publica `MANGA`).
- **NSFW**: obras com tag `hentai`, `adulto`, `loli`, `pornhwa`,
  `sexual-violence`, `erotico`, `erotica` ou `pornografico` são marcadas
  `nsfw: true` e filtradas no servidor quando `nsfw=0` (padrão do olho ativo).
- Página do capítulo bloqueada não existe nesse host (`access.allowed` é
  sempre `true`).

### Host Nexus (padrão)

- **Catálogo**: busca por título, título alternativo, autor ou artista (`q`) +
  seletores de **gênero** (30), **tipo** (`Mangá`, `Manhwa`, `Manhua`,
  `Webtoon`, `Novel`), **status** (`em lançamento`, `completo`, `em hiato`,
  `cancelado`) e **ordenação** (`Mais recentes`, `Melhor avaliados`,
  `Título A-Z`); 30 por página, com contador e paginação Anterior/Próxima.
  A busca com gênero usa `work_genres!inner` e o total vem do `Content-Range`
  (`Prefer: count=exact`). Cartões mostram capa, título, ano, status, tipo e
  quantidade de capítulos (RPC `get_chapter_counts_by_work`).
- O capítulo abre por UUID (`GET /api/manga/chapter/:id`); página bloqueada
  (`access.allowed: false`) vira 403 com `{ error: 'capítulo bloqueado' }`.

### Continuar lendo, ficha e leitor (comum aos hosts)

- **Continuar lendo**: fileira no topo da aba com as obras abertas no leitor
  (um registro por obra), capa, `Cap. N · pág. X` (quando já passou da primeira
  página) e **✕** para remover; clicar reabre o último capítulo **na página e na
  fração exatas em que a leitura parou**. Favoritos de mangá usam o coração no
  cartão e o botão **♡ Favoritar** na ficha (chaves
  `anime-desk-manga-favorites` e `anime-desk-manga-progress` no mesmo
  `library.js`).
- **Voltar para a lista onde parou**: ao abrir uma obra (ou sair do leitor e
  voltar), a aba **Mangás** guarda a rolagem da página (`window.scrollY`), o
  filtro e a página atual; **← Mangás** (ou o botão **Mangás** do topo com a
  ficha aberta) devolve a lista exatamente na mesma altura, sem recarregar.
- **Ficha da obra** (`#manga-work-view`): capa, título, título alternativo,
  meta (tipo, ano, status, demografia, nº de capítulos, nota), gêneros
  clicáveis (filtram o catálogo), roteiro/arte, sinopse, **♡ Favoritar** e
  **Ler cap. N** / **Continuar cap. N**, seguida da lista de capítulos em ordem
  (`Cap. N · rótulo` + título ou data), com o último capítulo lido marcado.
- **Leitor** (`#reader`, camada em tela cheia, o mais limpo possível): só três
  botões flutuantes — **← Mangá** (volta para a ficha da obra), **‹** (página
  anterior) e **›** (próxima página); sem barra de título, seletor de capítulo
  nem rodapé. Corpo com rolagem vertical — uma `<img>` por página webp (largura
  máxima 860 px, `loading="lazy"` da 4ª em diante, `referrerpolicy="no-referrer"`),
  ou parágrafos quando `is_novel`. Setas ←/→ também viram página e `Esc` volta
  para o mangá. A posição é salva continuamente (ao rolar e ao sair) como
  `page` (índice 0-based), `pageRatio` (fração dentro da página) e `scrollRatio`
  no registro de `anime-desk-manga-progress` do capítulo; ao reabrir o mesmo
  capítulo (botão **Continuar cap. N**, ficha ou fileira **Continuar lendo**,
  inclusive depois de recarregar o site) o leitor espera as imagens até a
  página salva e rola até exatamente aquele ponto; trocar de capítulo começa do
  topo. Ao abrir um capítulo, o progresso é salvo e a ficha passa a mostrar
  **Continuar cap. N**.

## NSFW (ativar/desativar)

Botão só com o **olho**, ao lado do **Buscar** na barra de filtros de
**Mangás** (fora da barra do topo). Vem **ativo por padrão**: sem nada no
`localStorage`, o botão aparece como **olho riscado** (roxo) e o conteúdo adulto
não aparece. A escolha fica em `localStorage["anime-desk-nsfw-v2"]` (`'1'`
ativo/oculto, `'0'` desativado/visível) e vale por navegador; a chave antiga
`anime-desk-nsfw`, de quando o valor era invertido, é descartada no load. O
ícone mostra o estado: **olho riscado** com o sistema ativo (conteúdo oculto) e
**olho aberto** (realçado em rosa) com o sistema desativado (conteúdo adulto
visível).

- **Ativo (padrão)**: o catálogo chama `GET /api/manga?...&nsfw=0` e o servidor
  filtra no Nexus por `content_ratings=not.ov.{ADULT,EROTICA,SEXUAL_VIOLENCE}`
  (o gênero **Hentai** também some do seletor) e, no Manga Livre, pelas tags
  adultas (`hentai`, `adulto`, `loli`, `pornhwa`, `sexual-violence` e
  variantes), com total e paginação já sem essas obras. Se a obra adulta
  estiver aberta, a ficha vira um aviso com o
  botão **Desativar NSFW e ver**; o leitor não abre; obras adultas em
  **Continuar lendo** ficam ocultas (o selo `nsfw` é guardado no
  favorito/progresso).
- **Desativado**: o catálogo mostra tudo; obras adultas ganham o selo **18+**
  no cartão (e em **Continuar lendo**) e o chip **18+ NSFW** na ficha.
- **O que conta como NSFW**: obra do Nexus cujo `content_rating` ou
  `content_ratings` traga `ADULT`, `EROTICA` ou `SEXUAL_VIOLENCE`, ou que tenha
  o gênero `Hentai`; obra do Manga Livre com tag adulta (`hentai`, `adulto`,
  `loli`, `pornhwa`, `sexual-violence`, `erotico`, `erotica`, `pornografico`).
  `GORE` e `SUGGESTIVE` (e `ecchi` no Manga Livre) continuam visíveis. O JSON
  do cartão, da ficha e do leitor trazem `nsfw: true/false`.
- **Parâmetro `nsfw` na API**: ausente/`1` mostra tudo; `0`/`false`/`off`/`no`
  oculta o conteúdo adulto. O cache do provedor separa os dois modos.
- Os animes do AnimeFire não trazem classificação adulta na API; o interruptor
  vale para os dois hosts de mangás.

## Perfil (nome + senha)

Aba **Perfil** (botão no topo; mostra o nome quando há sessão). Sem e-mail, sem
serviço externo: nome e senha apenas.

- **Criar perfil**: aba **Criar perfil** no cartão de entrada. Nome de 3 a 20
  caracteres (letras com acento, números, espaço, `.`, `-`, `_`); a chave da
  conta é o nome em minúsculas (então `Ana` e `ana` são o mesmo perfil). Senha
  de 6 a 100 caracteres, repetida no campo de confirmação. Nome já usado
  devolve 409 (`esse nome já está em uso`). Criar o perfil já entra.
- **Entrar**: aba **Entrar** com nome + senha; credencial errada devolve sempre
  `nome ou senha inválidos` (não diz se o nome existe). Depois de 20 tentativas
  em 1 minuto pelo mesmo IP, a rota responde 429.
- **Sessão**: o servidor devolve um token aleatório de 64 hex (`Bearer`); o
  navegador guarda `{ token, profile }` em `localStorage["anime-desk-account"]`
  e revalida em `GET /api/auth/me` ao abrir o site. O servidor guarda só o
  SHA-256 do token, com validade de 30 dias. **Sair** apaga a sessão nos dois
  lados.
- **Tela do perfil**: inicial do nome em avatar, nome, data de criação e
  contadores locais (favoritos de anime e de mangá, animes em andamento,
  mangás em leitura), botões **♥ Minha lista** e **Sair**.
- **Esqueci minha senha**: o link **Esqueci minha senha · Discord** leva
  (redireciona) para o convite do Discord do site, onde a recuperação é
  combinada. O endereço vem de `window.ANIME_DESK_DISCORD`
  (`ANIME_DESK_DISCORD=... npm run pages` no build; `public/config.js` no
  local). Sem endereço configurado, o clique mostra o aviso de que o link
  ainda não foi configurado.
- **Senha**: nunca é guardada nem devolvida; vira `{ salt, hash, iterations }`
  com PBKDF2-SHA256 (100.000 iterações, sal de 16 bytes) em `shared/accounts.js`.
  O perfil público na API é só `{ name, createdAt }`.
- **Onde mora**: no Worker, KV `ACCOUNTS` (chaves `acct:<nome>` e
  `sess:<sha256(token)>`; `wrangler.toml`); no servidor Node,
  `data/accounts.json` (contas + sessões, fora do git).

## Comentários

- Seção **Comentários** no fim da página do anime (por `animeId`): lista com
  nome, data/hora (pt-BR) e texto, mais recente primeiro, e formulário com
  **Seu nome** (até 40 caracteres, fica salvo em
  `localStorage["anime-desk-comment-name"]` para pré-preencher) e o
  comentário (3–1000 caracteres).
- Texto é guardado cru e escapado na renderização (sem HTML executável);
  caracteres de controle são removidos e espaços normalizados.
- Limites: 200 comentários por anime (os mais antigos caem), 1 envio a cada
  15s por IP (o IP vira só um hash de 16 hex no KV, não é guardado), corpo
  JSON limitado a 16 KB.
- Onde mora: no site publicado, KV `COMMENTS` do Worker (`wrangler.toml`);
  no servidor Node, `data/comments.json` (fora do git). Sem o binding, a rota
  responde 503 e a página mostra "comentários indisponíveis" na lista.

## Catálogo e busca

- O campo do topo busca por título (`/animes/pesquisar?q=`) e abre a tela de
  catálogo com o termo.
- Na tela de catálogo: campo de título, seletor de **gênero** (os 24 gêneros),
  seletor de **áudio** (`dublado`, `legendado`) e botão **Buscar**; mudar um
  seletor refaz a busca na hora.
- Sem título, a lista vem de `/animes` (catálogo completo, 30 por página, com
  `genre` e `audio` aplicados); com título, de `/animes/pesquisar` (aceita
  `genre` e `audio` junto do `q`).
- Grade de cartões com capa, título, ano, status e áudio; paginação
  **Anterior / Próxima** com contador (`página X de Y`).

## Página do anime

- Cabeçalho com capa, título, títulos alternativos, nota (0–10), ano, status,
  áudio, classificação etária, total de episódios, gêneros, sinopse e as ações
  **Favoritar** e **Continuar EP N**. Cada gênero é um botão (`.chip-link`):
  clicar abre o catálogo já filtrado por ele.
- **Escolha seu episódio**: uma aba por temporada (`T1`, `T2`…), episódios em
  ordem crescente de número, com **still próprio de cada episódio**, número
  (`Ep. 1`) e título. A capa do anime só entra quando o episódio não tem still.
  Episódio em andamento mostra a barra de progresso.
- Clicar num episódio abre o player no modal, já na faixa de áudio preferida
  (padrão: dublado quando existe; a última escolha fica em
  `localStorage["anime-desk-audio"]`).

## Player

- O episódio vem de `GET /api/episode/:id` com os streams por faixa de áudio
  (`dublado`, `legendado`); faixas `is_offline` ficam fora.
- Os botões de áudio aparecem abaixo do vídeo, junto de **Próximo: EP N →**
  (quando o episódio tem `nextEpisode`) e do seletor **Qualidade** (`Auto`,
  `480p`, `720p`, `1080p` — vem dos níveis do master).
- O stream toca pelo proxy do servidor:

```
GET /api/animefire/hls/:episodeId/:audio            master (.m3u8)
GET /api/animefire/hls/:episodeId/:audio?u=<url>    variante (.m3u8) ou segmento
```

- O proxy busca no CDN com `Referer`/`Origin` do site original e reescreve as
  URIs (inclusive `EXT-X-MAP:URI="…"`) para `?u=`.
- `?u=` só é aceito no mesmo host e no mesmo diretório do token do stream
  (`/i/<token>/…`) — não é proxy aberto.
- Playlist sai como `application/vnd.apple.mpegurl`; segmentos passam com o
  `Content-Type` original e `Range` (206) repassado.
- hls.js com recuperação de erro (2 tentativas: rede recarrega, mídia recupera);
  em navegador sem MSE cai no HLS nativo (Safari).
- Retomada: `Retomando de mm:ss` aparece no rodapé do modal ao pular para o
  ponto salvo.

## Rotas da API

| Rota | Função |
|---|---|
| `GET /api/health` | status + provedor (`animefire`) |
| `GET /api/home` | hero, fileiras e gêneros (cache de 10 min) |
| `GET /api/browse?q=&genre=&audio=&page=1` | catálogo, filtro e busca |
| `GET /api/anime/:id` | ficha do anime (temporadas, episódios, gêneros) |
| `GET /api/episode/:id` | streams do episódio com o caminho do proxy |
| `GET /api/animefire/hls/:episodeId/:audio` | proxy HLS (master; `?u=` para variante/segmento) |
| `GET /api/comments/:animeId` | comentários do anime (mais recente primeiro) |
| `POST /api/comments/:animeId` | envia comentário: JSON `{ name, text }` |
| `GET /api/manga?host=nexus|mangalivre&q=&genre=&type=&status=&sort=&page=1&nsfw=1` | catálogo de mangás (host padrão `nexus`), 30 por página; `nsfw=0` oculta obras adultas |
| `GET /api/manga/work/:slug` | ficha do mangá + capítulos (Nexus: slug/UUID; Manga Livre: `ml:<slug>`) |
| `GET /api/manga/chapter/:chapterId` | páginas do capítulo, vizinhos e lista da obra (Nexus: UUID; Manga Livre: `ml:<slug>`) |
| `POST /api/auth/register` | cria perfil: JSON `{ name, password }` → `{ token, profile }` (201) |
| `POST /api/auth/login` | entra: JSON `{ name, password }` → `{ token, profile }` |
| `GET /api/auth/me` | perfil da sessão (`Authorization: Bearer <token>`) |
| `POST /api/auth/logout` | encerra a sessão do token enviado |

## Estrutura

```
anime-desk/
├─ package.json
├─ server.js               # rotas HTTP Express e proxy (Node)
├─ shared/
│  ├─ animefire-core.js    # provedor + normalização + regras do proxy HLS
│  ├─ nexus-core.js        # provedor de mangás (PostgREST + read-chapter)
│  ├─ mangalivre-core.js   # host Manga Livre (REST do WordPress + HTML ficha/capítulo)
│  ├─ accounts.js          # regras de perfil (nome, senha PBKDF2, sessão)
│  ├─ comments.js          # validação/limpeza de comentários + hash de IP
│  ├─ decades.js           # seleção pura das fileiras por década
│  └─ decades-data.js      # snapshot do catálogo por década (gerado)
├─ src/
│  ├─ animefire.js         # invólucro Node do núcleo (node:stream)
│  ├─ nexus.js             # instância Node do provedor de mangás
│  ├─ mangalivre.js        # instância Node do host Manga Livre
│  ├─ accounts.js          # contas locais (data/accounts.json)
│  └─ comments.js          # store local de comentários (data/comments.json)
├─ worker/
│  ├─ worker.js            # invólucro Worker: CORS, rotas, Response em stream, comentários no KV
│  └─ wrangler.toml        # binding COMMENTS (KV)
├─ public/
│  ├─ index.html           # home, catálogo, Minha lista, perfil, mangás, leitor, página do anime (com comentários) e player
│  ├─ bg.svg               # background personalizado (cena noturna original)
│  ├─ config.js            # base da API (vazio no local; gerado no build)
│  ├─ library.js           # favoritos, "continuar assistindo" e mangás (localStorage)
│  ├─ app.js               # hero em slides, fileiras, busca, temporadas, episódios, player, listas, mangás, leitor, comentários
│  └─ style.css
├─ scripts/
│  ├─ build-pages.mjs      # gera dist-pages/ (copia public/ e injeta config.js)
│  └─ build-decades.mjs    # varre /animes e regenera shared/decades-data.js
├─ tests/
│  ├─ core.test.mjs        # núcleo compartilhado (fetch stub)
│  ├─ worker.test.mjs      # rotas, CORS e proxy HLS do Worker
│  ├─ comments.test.mjs    # validação, Worker+KV e store local de comentários
│  ├─ decades.test.mjs     # seleção por década + coerência do dataset
│  ├─ nexus.test.mjs       # provedor de mangás (list/work/chapter, filtro NSFW, fetch stub)
│  ├─ mangalivre.test.mjs  # host Manga Livre (parsers HTML, list/work/chapter, prefixo ml:, fetch stub)
│  ├─ accounts.test.mjs    # contas: regras, PBKDF2, Worker+KV e store local
│  └─ library.test.mjs     # favoritos/progresso de anime e mangá em localStorage (vm)
└─ deploy/
   └─ cloudflare-tunnel.ps1
```

`data/` (comentários locais do Node) e `dist-pages/` ficam fora do git.

## Testes e verificação

```bash
npm run check    # node --check em todos os arquivos JS
npm test         # node --test tests/  (94 testes, sem dependências)
npm run decades  # regenera shared/decades-data.js (varre ~117 páginas)
```

## Deploy

O app é um servidor Node (Express + proxy HLS): **GitHub Pages não roda o
Express**, então o site público usa Pages para o frontend estático e um
Cloudflare Worker como backend.

### GitHub Pages + Cloudflare Worker

- `https://s4guadin.github.io/anime-desk/` — frontend estático (`public/`),
  publicado na branch `gh-pages` (conteúdo de `dist-pages/`).
- `https://anime-desk-proxy.saguasclient.workers.dev` — Worker em
  `worker/worker.js`, com as mesmas rotas `/api/*` do `server.js` (home,
  catálogo, busca, ficha, episódio e proxy HLS com Range).
- `public/config.js` define `window.ANIME_DESK_API`; no build de Pages
  (`scripts/build-pages.mjs`) ele recebe a URL do Worker, no Node local fica
  vazio e as chamadas usam a mesma origem.
- O Worker aceita CORS apenas de `https://s4guadin.github.io` e
  `http://localhost:3000` / `http://127.0.0.1:3000`.
- Comentários no Worker usam o KV `COMMENTS` (namespace criado uma vez com
  `npx wrangler@4.176.1 kv namespace create COMMENTS --update-config`; o id
  fica no `wrangler.toml`).
- Contas usam o KV `ACCOUNTS` (criado do mesmo jeito com
  `npx wrangler@4.176.1 kv namespace create ACCOUNTS --update-config`). Sem o
  binding `ACCOUNTS`, o Worker cai no `COMMENTS` para não derrubar as contas;
  as chaves têm prefixos próprios (`acct:` e `sess:`).
- O link do Discord usado na recuperação de perfil vai no build:
  `ANIME_DESK_DISCORD=https://discord.gg/xxxx npm run pages`.

```bash
ANIME_DESK_API=https://anime-desk-proxy.saguasclient.workers.dev npm run pages
# publique o conteúdo de dist-pages/ na branch gh-pages (site de Pages)

# Worker: o wrangler usa a conta autenticada, ou CLOUDFLARE_ACCOUNT_ID no ambiente
cd worker && npx wrangler@4.176.1 login && npx wrangler@4.176.1 deploy
```

O `worker/wrangler.toml` não guarda `account_id`; o deploy usa a sessão do
`wrangler login` ou a variável `CLOUDFLARE_ACCOUNT_ID`. `npx wrangler deploy
--dry-run` valida o bundle (inclui o import de `../shared/animefire-core.js`).

### Render (plano free)

1. `render.com` → **New** → **Blueprint** → conecte o repositório `anime-desk`.
2. `render.yaml` já define build (`npm ci --omit=dev`), start (`npm start`) e
   health check em `/api/health`.
3. Render injeta `PORT`; o app lê de `process.env.PORT`.

O IP de datacenter do Render pode ser bloqueado pelo Cloudflare do AnimeFire ou
do CDN; se a API responder 403/502, rode de uma máquina local (Docker/VPS) ou
pelo túnel abaixo. O disco não guarda estado: catálogo e streams são sempre
buscados ao vivo.

### Docker / VPS

```bash
docker build -t anime-desk .
docker run -p 3000:3000 anime-desk
```

### Cloudflare Tunnel (sem domínio)

Com o `cloudflared` instalado (`winget install --id Cloudflare.cloudflared -e`):

```powershell
powershell -ExecutionPolicy Bypass -File deploy\cloudflare-tunnel.ps1
```

O script sobe o servidor se precisar e abre um quick tunnel
`https://....trycloudflare.com` (a URL muda a cada execução).

## Notas técnicas

- Todo o catálogo, as capas (TMDB via AnimeFire), os títulos e os episódios vêm
  da API do AnimeFire; o app não mantém banco nem cache em disco — só cache em
  memória de 10 minutos por consulta.
- O caminho do stream é opaco por episódio e a URL é estável para o mesmo
  episódio; o host do CDN é lido do payload, então mudança de host não exige
  mexer no código.
- As fileiras por década usam snapshot estático (a API não aceita filtro de
  ano): catálogo novo só entra nas décadas depois de `npm run decades` e novo
  deploy do Worker; `/api/home` acrescenta as décadas e a fileira Filmes
  depois das fileiras da API (cache de 10 min).
- Faixas marcadas `is_offline` não aparecem no player; episódio sem nenhuma
  faixa online mostra "Sem stream disponível para este episódio".
- A API do AnimeFire é pública; o app só lê (nenhum POST/PUT).
- Favoritos e progresso são por navegador/perfil: não sincronizam entre
  dispositivos. Chaves: `anime-desk-favorites`, `anime-desk-progress`,
  `anime-desk-manga-favorites`, `anime-desk-manga-progress`,
  `anime-desk-audio`, `anime-desk-comment-name`, `anime-desk-account`
  (token + nome do perfil logado), `anime-desk-nsfw-v2` (`'1'`/`'0'`, ausente
  = ativo, conteúdo adulto oculto; a antiga `anime-desk-nsfw` é removida).
- Contas são locais ao site (KV/JSON): não há e-mail, verificação nem
  recuperação automática de senha — quem perde a senha é levado ao Discord do
  site. Não existe sincronização entre contas e os favoritos/progresso locais
  do navegador.
- Os mangás vêm do catálogo público do Nexus (PostgREST + edge `read-chapter`
  do Supabase deles) com a chave anônima que o próprio site publica no bundle;
  o app só lê. Capas/páginas são carregadas direto de
  `assets.nexusmangas.com` no navegador (sem proxy). A edge devolve URLs
  assinadas pelo host deles; se o Nexus mudar o caminho das páginas ou o nome
  da edge, `shared/nexus-core.js` é o único arquivo a ajustar. Busca/filtro e
  contagem de capítulos são resolvidos no servidor (o Nexus faz tudo no
  cliente dele).
- Comentários são públicos por anime e compartilhados entre visitantes (KV no
  Worker); não há login nem edição/exclusão de comentário.
- No servidor Node os comentários ficam em `data/comments.json` (ignorado pelo
  git); em Docker/Render o disco é efêmero, então o histórico local zera no
  redeploy.
