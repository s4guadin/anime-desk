# anime-desk

Catálogo e player de anime no estilo de site de streaming, com um provedor só:
o **AnimeFire** (`animefire.one`). Home com destaques e fileiras, busca com
filtros, página do anime com temporadas e episódios organizados, e player HLS
no navegador.

## Stack

- Node.js 20+ (ESM)
- Express
- API do AnimeFire (`api.animefire.one`): home, catálogo, busca, ficha,
  temporadas, episódios e streams HLS
- hls.js no navegador (servido pelo próprio app em `/vendor/hls.min.js`)
- Proxy HLS no servidor: o CDN de vídeo só aceita a origem do AnimeFire, então
  playlists e segmentos passam por `/api/animefire/hls/…`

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

## Home

- **Hero** com os destaques do AnimeFire (backdrop, título, ano, status, áudio
  e sinopse), troca automática a cada 9s, botões **Ver episódios** e
  **Assistir ep. 1**, e marcadores para pular de destaque.
- **Barra de gêneros**: os 24 gêneros do catálogo (Ação, Aventura, Comédia…)
  abrem o catálogo já filtrado; **Todos** abre o catálogo completo.
- **Fileiras** vindas dos carrosséis do AnimeFire: Novos episódios, Novos
  animes dublados, Mais curtidos, Em breve, Melhores em lançamento, Top 10 da
  semana, Novidades e as fileiras temáticas (`tag-demons`, `tag-school`,
  `tag-martial-arts`, `tag-swordplay`, `tag-love-triangle`, `tag-politics`,
  `tag-war`, `tag-witch`, `tag-robots`, `tag-post-apocalyptic`, `tag-vampire`,
  `tag-idol`, `tag-animals`, `tag-guns`).
- **Novos episódios** mostra cartões de episódio (`EP 9`) e abre direto no
  player do episódio, na temporada certa.
- Cartões de anime abrem a página do anime.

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
  áudio, classificação etária, total de episódios, gêneros e sinopse — tudo da
  ficha `/anime/:id` do AnimeFire.
- **Escolha seu episódio**: uma aba por temporada (`T1`, `T2`…), episódios em
  ordem crescente de número, com **still próprio de cada episódio**, número
  (`Ep. 1`) e título. A capa do anime só entra quando o episódio não tem still.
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

## Rotas da API

| Rota | Função |
|---|---|
| `GET /api/health` | status + provedor (`animefire`) |
| `GET /api/home` | hero, fileiras e gêneros (cache de 10 min) |
| `GET /api/browse?q=&genre=&audio=&page=1` | catálogo, filtro e busca |
| `GET /api/anime/:id` | ficha do anime (temporadas, episódios, gêneros) |
| `GET /api/episode/:id` | streams do episódio com o caminho do proxy |
| `GET /api/animefire/hls/:episodeId/:audio` | proxy HLS (master; `?u=` para variante/segmento) |

## Estrutura

```
anime-desk/
├─ package.json
├─ server.js          # rotas HTTP e proxy
├─ src/
│  └─ animefire.js    # provedor: home, catálogo/busca, ficha, episódio, proxy HLS
├─ public/
│  ├─ index.html      # home, catálogo, página do anime e modal do player
│  ├─ app.js          # hero, fileiras, busca, temporadas, episódios, player
│  └─ style.css
└─ deploy/
   └─ cloudflare-tunnel.ps1
```

## Deploy

O app é um servidor Node (Express + proxy HLS): **GitHub Pages não roda o
Express**, então o site público usa Pages para o frontend estático e um
Cloudflare Worker como backend.

### GitHub Pages + Cloudflare Worker

- `https://s4guadin.github.io/anime-desk/` — frontend estático (`public/`),
  publicado na branch `gh-pages` (git push a partir de `dist-pages/`).
- `https://anime-desk-proxy.saguasclient.workers.dev` — Worker em
  `worker/worker.js`, com as mesmas rotas `/api/*` do `server.js` (home,
  catálogo, busca, ficha, episódio e proxy HLS com Range).
- `public/config.js` define `window.ANIME_DESK_API`; no build de Pages
  (`scripts/build-pages.mjs`) ele recebe a URL do Worker, no Node local fica
  vazio e as chamadas usam a mesma origem.
- O Worker aceita CORS apenas de `https://s4guadin.github.io` e
  `http://localhost:3000`.

```bash
npm run pages                                   # gera dist-pages/
cd worker && npx wrangler@4.176.1 deploy        # republica o Worker
```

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
- Faixas marcadas `is_offline` não aparecem no player; episódio sem nenhuma
  faixa online mostra "Sem stream disponível para este episódio".
- A API do AnimeFire é pública; o app só lê (nenhum POST/PUT).
