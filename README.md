# anime-desk

Catálogo e player de anime no estilo de site de streaming: home com destaques,
fileiras por categoria, filtro por gênero e busca de releases no nyaa.si.
O vídeo é servido por WebTorrent direto no navegador.

## Stack

- Node.js 20+ (ESM)
- Express
- AniList GraphQL (capas, banners, notas, gêneros, sinopses)
- Kitsu API como fonte reserva do catálogo quando o AniList limita por IP (429)
- TVmaze para nomes de episódio por temporada (sem chave de API)
- Cheerio (parse da listagem do nyaa)
- WebTorrent (cliente BitTorrent com streaming)
- hls.js (player HLS dos streams indexados do AnimeFire)
- ffmpeg (remux de mkv/avi para mp4 com cache em disco)
- Legendas do container (ASS/SSA/SRT) extraídas para WebVTT sob demanda

## Instalação

```bash
npm install
npm start
```

Abre em `http://localhost:3000`.

Variáveis de ambiente:

| Variável      | Padrão            | Uso                          |
|---------------|-------------------|------------------------------|
| `PORT`        | `3000`            | Porta HTTP                   |
| `NYAA_BASE`   | `https://nyaa.si` | Espelho/proxy do nyaa        |
| `FFMPEG_PATH` | automático        | Caminho do binário ffmpeg    |
| `CATALOG_PROVIDER` | automático   | Força `anilist` ou `kitsu`   |
| `SEARCH_PROVIDERS` | `nyaa,animetosho` | Provedores de busca de release, em ordem de prioridade |
| `ANIMETOSHO_BASE` | `https://animetosho.org` | Espelho do Anime Tosho |
| `ANIMEFIRE_API` | `https://api.animefire.one` | API do provedor AnimeFire |
| `ANIMEFIRE_SITE` | `https://animefire.one` | Origem enviada ao CDN do AnimeFire |
| `REMUX_MAX_FILES` | `8`           | Máximo de mp4 no cache       |
| `REMUX_MAX_BYTES` | `2147483648`  | Tamanho máximo do cache (2 GB) |
| `SUBS_MAX_FILES`  | `40`          | Máximo de `.vtt` no cache de legendas |

O servidor procura o ffmpeg nesta ordem: `FFMPEG_PATH`, o binário do pacote
`ffmpeg-static` (instalado pelo `npm install`), a instalação do winget e, por
fim, `ffmpeg` no `PATH`. No Windows, sem o pacote:

```powershell
winget install Gyan.FFmpeg
```

## Home

- **Hero** com os animes em alta, banner, sinopse e troca automática a cada 9s.
- **Fileiras**: Em alta, Temporada atual, Populares, Aclamados, Descubra algo novo.
- **Descubra algo novo** embaralha um pool de 150 animes a cada carregamento.
- **Filtro por gênero** aplicado no cliente sobre todas as fileiras.
- Clique em qualquer capa para abrir a grade de episódios daquele anime.

## Página do anime

- Cabeçalho com capa, nota, ano, episódios, gêneros e sinopse.
- **Escolha seu episódio**: grade de cartões (`Ep. 1`, `Ep. 2`, …) com miniatura,
  nome do episódio e o número de releases daquele episódio no canto.
- **Uma aba por temporada** (`T1`, `T2`, `T3`…): episódio da temporada 3 fica em
  `T3`, com numeração recomeçando do 1 em cada aba. Release sem `S3`/`3rd Season` no
  título é encaixado pela tabela `season-offsets.json`; o que não casa com nenhuma
  temporada vai para **Sem temporada**.
- A **ordem é a da ficha oficial**, não a ordem em que o nyaa devolveu: o TVmaze
  fornece temporada + episódio e o AniList a lista da série; a grade mostra todos os
  episódios dessa lista, inclusive os que ainda não têm release (esmaecidos e
  desabilitados). Quando os releases usam outra numeração (temporada do tracker em
  série contínua), vale o `season-offsets.json`; sem referência que cubra os
  releases, a grade volta a ser montada a partir deles.
- **Clique no episódio abre o player direto**, no release com mais seeds daquele
  episódio (empate: o arquivo menor). A lista completa de releases do episódio fica
  atrás do modal — feche o player para trocar de fansub/resolução.
- Clique num episódio: abre só os releases dele (`EP 12 · Nome do episódio`, fansub,
  resolução, tamanho, seeds, **Assistir**, link para o nyaa) e um **← Todos os
  episódios** para voltar.
- Filmes e especiais (release sem número de episódio) ficam abaixo da grade, em
  **Filmes e especiais**. Packs e batches não aparecem em lugar nenhum.
- Busca automática no nyaa usando o título romaji; o campo para editar o título
  aparece quando a busca é feita pela barra do topo.
- Cada release mostra fansub, resolução, tamanho, seeds e link para o nyaa.
- Releases com episódio identificado aparecem pelo nome do episódio, não pelo nome
  do arquivo: `EP 1071 · Luffy's Peak - Attained! Gear Five`, com o título original
  do torrent em cinza embaixo.
- Nomes vêm de três fontes, nesta ordem: **TVmaze** (temporada + episódio, o mesmo
  recorte do tracker), **AniList** `streamingEpisodes` e **Kitsu** por número
  (`/api/episodes/:id?numbers=`). Cada uma tem cache em disco de 30 dias.
- Séries contínuas em que o tracker numera por temporada e a fonte numera a série
  inteira (One Piece S23E01) usam `season-offsets.json` na raiz; sem o mapa, as
  linhas dessas temporadas mostram o nome do release em vez de um nome errado.
- Botão **Assistir** abre o player modal e inicia o streaming.
- Enquanto o vídeo baixa, uma barra mostra o progresso do arquivo; mkv/avi
  mostram o progresso da conversão para mp4 com ETA.

## Busca de releases

- Dois provedores rodam em paralelo: **nyaa.si** (principal, com categorias) e
  **Anime Tosho** (`animetosho.org`, agregador com magnet, seeds, tamanho e data).
- **Paginação**: com um anime aberto a busca pede 3 páginas de cada provedor (~450
  resultados); o botão **Buscar mais** sobe até 6 páginas por provedor.
- **Busca por temporada**: depois da primeira leva, o cliente refaz a busca como
  `Título S2`, `S3`… para as temporadas vistas nos resultados, e junta o que faltava
  — é o que traz temporada antiga que a ordenação por seeds deixou de fora.
- **Só episódio isolado**: release com mais de um episódio fica fora da lista —
  pack com intervalo (`(01-51)`), `Batch`, `Season 3 (Episodes 3,4,5,12)`. O filtro
  vale nas duas telas: grade de episódios e lista corrida da busca. Filmes e
  especiais (sem número de episódio) continuam em **Filmes e especiais**.
- Resultado é uma lista só: deduplicada por **info hash** (o mesmo release visto nos
  dois aparece uma vez, ficando a versão do provedor de maior prioridade) e ordenada
  por seeders, depois data.
- Cada linha de outro provedor ganha um chip com a origem (`animetosho`).
- `SEARCH_PROVIDERS=nyaa` desliga o segundo; `SEARCH_PROVIDERS=animetosho` testa o
  reserva sozinho.
- Se um provedor falhar, o outro responde e a resposta traz `errors` com o motivo.
  Só dá erro quando os dois falham.
- O Anime Tosho ignora a categoria do nyaa (Legendado/Raw): ele não tem esse filtro.

## AnimeFire (host dos episódios)

Todo anime aberto no catálogo (AniList) é casado pelo título com o índice do
`animefire.one` (`GET /api/animefire/match?q=`). Quando casa, o AnimeFire é o
host da grade de episódios:

- **Grade organizada pelo provedor**: uma aba por temporada (`T1`, `T2`…),
  episódios em ordem crescente de número, título do episódio e **still próprio
  de cada episódio** (não repete a capa do anime; a capa só é o fallback).
- **Clique no episódio** abre o player modal com o stream HLS do AnimeFire. As
  faixas de áudio viram botões em `#files` (Dublado / Legendado, só as online) e
  o seletor de **Qualidade** vem dos níveis do master (`Auto`, `480p`, `720p`,
  `1080p`).
- **Lista do episódio** (atrás do player): a linha `animefire` (chip `HLS`,
  botão **Assistir** e link para a ficha no site) e, quando a numeração bate, os
  releases de torrent do mesmo `temporada:episódio`.
- **Filmes e especiais** dos releases continuam no bloco `Filmes e especiais`.
- Sem correspondência no AnimeFire, a grade volta a ser montada pelos releases
  (TVmaze/AniList/`season-offsets.json`), como antes.
- Episódio sem faixa disponível (`is_offline`) fica fora da lista de áudios.

Os streams são HLS servidos por CDN de terceiros (ex.: `akumast.net`) com
`Access-Control-Allow-Origin` restrito ao `animefire.one`, por isso o navegador
não pode buscá-los direto de outro domínio. O servidor faz o proxy:

```
GET /api/animefire/hls/:episodeId/:audio            master (.m3u8)
GET /api/animefire/hls/:episodeId/:audio?u=<url>    variante (.m3u8) ou segmento
```

- O proxy resolve o master a partir da URL guardada no episódio, busca no CDN com
  `Referer`/`Origin` do site original e reescreve todas as URIs (inclusive
  `#EXT-X-MAP:URI="…"`) para continuarem em `?u=`.
- `?u=` só é aceito quando o alvo continua no **mesmo host e no mesmo diretório
  do token** do stream (`/i/<token>/…`) — não é proxy aberto.
- Playlist sai como `application/vnd.apple.mpegurl`; segmentos passam com o
  `Content-Type` original e `Range` (206) repassado.
- O player usa `hls.js` servido localmente em `/vendor/hls.min.js`; em navegador
  sem MSE cai no HLS nativo (Safari).
- O caminho do stream é opaco por episódio e a URL é estável para o mesmo
  episódio; o master lista as qualidades de verdade e o payload traz
  `qualities` para exibição.

## Streaming e cache

- `mp4`/`webm` vão direto pelo `/api/stream` (com `Range` e seeking).
- `mkv`/`avi` passam pelo ffmpeg na **primeira reprodução**: o vídeo é copiado
  sem reencode (`-c:v copy`, áudio AAC) para `data/remux/<hash>-<idx>.mp4`.
  O player mostra a porcentagem e o ETA; ao terminar, o arquivo é servido com
  `Range` como qualquer mp4.
- As próximas reproduções do mesmo arquivo abrem na hora, inclusive depois de
  reiniciar o servidor (o cache fica em disco).
- O cache é podado automaticamente pelos limites `REMUX_MAX_FILES` e
  `REMUX_MAX_BYTES`.

## Legendas

- A lista de faixas vem do cabeçalho do arquivo: `GET /api/subs/:hash/:idx` custa
  poucos KB e devolve `{ track, codec, lang, title, supported, label, state }`.
- O botão **Legendas** aparece no player quando o arquivo tem faixas. Escolher uma
  faixa extrai o stream para `data/subs/<hash>-<idx>-<track>.vtt` e o player
  carrega como `<track kind="subtitles">`, com o seletor nativo do navegador
  desligado — quem manda é o menu do site.
- ASS/SSA, SRT e WebVTT convertem direto. Legendas em imagem (`hdmv_pgs_subtitle`,
  `dvd_subtitle`, `xsub`) vêm marcadas como **imagem (sem conversão)** e ficam
  desabilitadas: converter exigiria reencode de vídeo.
- A extração lê o arquivo inteiro, porque a faixa é intercalada no container. Na
  primeira vez isso significa baixar o episódio todo uma vez; o progresso e o ETA
  aparecem no rodapé do player. Depois, o `.vtt` sai do disco na hora.
- O idioma escolhido fica em `localStorage` (`anime-desk-subs-lang`). Se a mesma
  faixa já estiver em cache, ela liga sozinha no próximo episódio.
- Filmes e episódios em mp4 com faixas internas também funcionam: o mesmo endpoint
  lê o mp4 pelo `/api/stream`.

## Nomes de episódio

- `streamingEpisodes` do AniList cobre parte da série. O que falta é pedido ao Kitsu
  por número, uma consulta por episódio (máx. 40 por lote), com cache em
  `data/episodes/<anilistId>.json` por 30 dias.
- `season-offsets.json` na raiz resolve as séries contínuas, em que o tracker numera
  por temporada e a fonte numera a série inteira:

```json
{
  "21": { "23": 1071 },
  "97940": { "2": 52, "3": 103, "4": 154 }
}
```

  Lê: AniList id 21, temporada 23 do tracker começa no episódio absoluto 1071;
  Black Clover (97940) temporada 2 começa no 52, a 3 no 103, a 4 no 154. Sem a
  entrada, o código tenta a numeração direta e, se a lista vier em numeração absoluta
  (`Episódio 13` numa temporada de 12), aplica o deslocamento pelo tamanho da lista.
  Se nada casar, a linha volta a mostrar o nome do release.

## Rotas da API
| Rota | Função |
|---|---|
| `GET /api/home` | hero, fileiras, gêneros (cache de 60 min) |
| `GET /api/anime/:id` | metadados de um anime no AniList |
| `GET /api/search?q=&c=1_2&page=1` | busca no nyaa, devolve magnet, seeds, tamanho |
| `GET /api/episodes/:id?numbers=1,2,3` | nomes de episódio no Kitsu para os números pedidos |
| `GET /api/episodes/:id/seasons` | nomes por temporada do TVmaze (`{"2":{"7":"…"}}`) |
| `POST /api/open` | recebe `{ magnet }`, adiciona no WebTorrent, devolve `infoHash` |
| `GET /api/status/:hash` | progresso, peers e lista de arquivos |
| `GET /api/stream/:hash/:idx` | arquivo com suporte a `Range` (mp4/webm) |
| `POST /api/remux/:hash/:idx/prepare` | enfileira o remux para mp4 (cache) |
| `GET /api/remux-status/:hash/:idx` | estado, porcentagem e ETA do remux |
| `GET /api/remux/:hash/:idx` | mp4 já convertido, com `Range` |
| `GET /api/subs/:hash/:idx` | faixas de legenda do arquivo + estado do cache |
| `POST /api/subs/:hash/:idx/:track/prepare` | enfileira a extração da faixa para WebVTT |
| `GET /api/subs/:hash/:idx/:track/status` | estado, porcentagem e ETA da extração |
| `GET /api/subs/:hash/:idx/:track.vtt` | o `.vtt` extraído (`text/vtt`) |
| `GET /api/health` | status + flag `ffmpeg` |
| `GET /api/animefire/search?q=&page=1` | busca de animes no AnimeFire |
| `GET /api/animefire/match?q=` | melhor correspondência pelo título já com episódios (temporada, número, título, still, áudio) |
| `GET /api/animefire/anime/:id` | ficha do AnimeFire (temporadas, episódios, gêneros) |
| `GET /api/animefire/episode/:id` | streams do episódio com o caminho do proxy |
| `GET /api/animefire/hls/:episodeId/:audio` | proxy HLS (master; `?u=` para variante/segmento) |

## Estrutura

```
anime-desk/
├─ package.json
├─ server.js          # rotas HTTP, Range, remux
├─ src/
│  ├─ catalog.js      # escolhe AniList ou Kitsu e guarda o último catálogo bom
│  ├─ anilist.js      # metadados, capas e home pelo AniList
│  ├─ kitsu.js        # fonte reserva do catálogo
│  ├─ nyaa.js         # scraping + normalização + cache
│  ├─ animetosho.js   # segundo provedor de busca (magnet, seeds, data)
│  ├─ animefire.js    # provedor de episódios: busca, ficha, HLS + proxy
│  ├─ search.js       # roda os provedores, deduplica por info hash, ordena
│  ├─ ffmpeg.js       # descobre o binário do ffmpeg
│  ├─ remux.js        # fila de conversão + cache em data/remux
│  ├─ subtitles.js    # faixas do container -> WebVTT, cache em data/subs
│  ├─ episodes.js     # nomes de episódio no Kitsu por número, cache em data/episodes
│  ├─ tvmaze.js       # nomes por temporada no TVmaze, cache em data/tvmaze
│  ├─ offsets.js      # lê season-offsets.json (temporada -> episódio absoluto)
│  └─ torrents.js     # registry WebTorrent, status, GC de 45min└─ public/
   ├─ index.html      # home, browse e modal do player
   ├─ app.js          # hero, fileiras, filtros, releases, player
   └─ style.css
```

## Deploy

GitHub Pages **não roda** este projeto: ele é um servidor Node com WebTorrent e
ffmpeg, não um site estático. Pages só entrega HTML/CSS/JS. Use um host com
runtime Node.

### Render (plano free)

1. Acesse `render.com` → **New** → **Blueprint**.
2. Conecte o repositório `anime-desk`.
3. O `render.yaml` já define build, start e health check. O build roda o
   `install.js` do `ffmpeg-static` para garantir o binário do ffmpeg.
4. Render injeta `PORT` automaticamente; o app lê de `process.env.PORT`.

Limitações do free: a instância hiberna após inatividade e o IP é de datacenter —
o nyaa pode responder 403 por Cloudflare. Se acontecer, use `NYAA_BASE` com um
espelho. O disco é efêmero (o cache de remux some a cada deploy/spin-down) e a
CPU é limitada, então converter um episódio grande pode demorar; o player mostra
o progresso e o restante do site continua funcionando.

O IP compartilhado do Render também costuma tomar **HTTP 429 do AniList**. O app
já contorna isso: tenta o AniList com retry, cai para o Kitsu e, se os dois
falharem, serve o último catálogo salvo em `data/home-cache.json`. A resposta de
`/api/home` traz `source` (`anilist`, `kitsu` ou `cache`) para conferir.

### Docker / VPS

```bash
docker build -t anime-desk .
docker run -p 3000:3000 anime-desk
```

O Dockerfile instala o ffmpeg, então mkv/avi toca sem configuração extra.

### Cloudflare Tunnel (sem domínio)

Com o `cloudflared` instalado (`winget install --id Cloudflare.cloudflared -e`),
o script abaixo sobe o servidor se necessário e abre o túnel:

```powershell
powershell -ExecutionPolicy Bypass -File deploy\cloudflare-tunnel.ps1
```

A URL `https://....trycloudflare.com` aparece no terminal e muda a cada execução.
Mantenha a janela aberta; o site fica no ar enquanto o PC estiver ligado.

Quick tunnels são para teste/demonstração: não têm garantia de uptime e a URL é
temporária. Para um endereço fixo é preciso um domínio na Cloudflare e um túnel
nomeado (`cloudflared tunnel create anime-desk` + `cloudflared tunnel route dns`),
rodando como serviço do Windows.

Também é possível apontar o domínio para o Render pela Cloudflare, mas o vídeo
deve ficar em DNS-only (nuvem cinza), porque o proxy gratuito não deve ser usado
para servir mídia.

## Notas técnicas

- O AniList responde em inglês; os títulos priorizam o romaji, que é o que os
  fansubs usam nos nomes dos torrents.
- Catálogo: AniList → Kitsu → cache em disco. Se `/api/home` mostrar 429, o
  fallback já assume; use `CATALOG_PROVIDER=kitsu` para testar a fonte reserva.
- Se o nyaa bloquear seu IP (Cloudflare/403), aponte `NYAA_BASE` para um espelho.
- Torrents com poucos seeders demoram para iniciar; o buffer cresce com os peers.
- HEVC em mp4 só toca em navegadores com suporte. O remux copia o vídeo sem
  recodificar e converte o áudio para AAC.
- Cache em `%TEMP%\anime-desk-cache`; torrents ociosos por 45 min são destruídos.
- O catálogo exibido é de responsabilidade de quem opera a instância. Torrents
  de anime licenciado continuam sujeitos às leis de direito autoral da região.
- Nomes de episódio: o TVmaze entra primeiro porque numera por temporada, igual ao
  tracker (Black Clover S2E7 → "Beyond Tenacity"); ele não cobre tudo, então o
  AniList e o Kitsu completam. Séries que o TVmaze catalogou por ano, como Naruto,
  não casam com o recorte do tracker — nesses casos vale o número direto.
  Temporadas de séries contínuas que nenhuma das três fontes recorta igual ainda
  precisam de `season-offsets.json`; sem ele a linha mostra o release.
