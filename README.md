# anime-desk

Catálogo e player de anime no estilo de site de streaming: home com destaques,
fileiras por categoria, filtro por gênero e busca de releases no nyaa.si.
O vídeo é servido por WebTorrent direto no navegador.

## Stack

- Node.js 20+ (ESM)
- Express
- AniList GraphQL (capas, banners, notas, gêneros, sinopses)
- Cheerio (parse da listagem do nyaa)
- WebTorrent (cliente BitTorrent com streaming)
- ffmpeg (remux de mkv/avi para mp4 fragmentado)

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
| `FFMPEG_PATH` | `ffmpeg`          | Caminho do binário ffmpeg    |

ffmpeg no Windows:

```powershell
winget install Gyan.FFmpeg
```

## Home

- **Hero** com os animes em alta, banner, sinopse e troca automática a cada 9s.
- **Fileiras**: Em alta, Temporada atual, Populares, Aclamados, Descubra algo novo.
- **Descubra algo novo** embaralha um pool de 150 animes a cada carregamento.
- **Filtro por gênero** aplicado no cliente sobre todas as fileiras.
- Clique em qualquer capa para abrir os releases daquele anime.

## Página do anime

- Cabeçalho com capa, nota, ano, episódios, gêneros e sinopse.
- Busca automática no nyaa usando o título romaji (editável).
- Releases separados em **Batches e temporadas** e **Episódios e filmes**.
- Ordenação por seeds, tamanho ou data; filtro por tipo.
- Cada release mostra fansub, resolução, tamanho, seeds e link para o nyaa.
- Botão **Assistir** abre o player modal e inicia o streaming.

## Rotas da API

| Rota | Função |
|---|---|
| `GET /api/home` | hero, fileiras, gêneros (cache de 20 min) |
| `GET /api/anime/:id` | metadados de um anime no AniList |
| `GET /api/search?q=&c=1_2&page=1` | busca no nyaa, devolve magnet, seeds, tamanho |
| `POST /api/open` | recebe `{ magnet }`, adiciona no WebTorrent, devolve `infoHash` |
| `GET /api/status/:hash` | progresso, peers e lista de arquivos |
| `GET /api/stream/:hash/:idx` | arquivo com suporte a `Range` (mp4/webm) |
| `GET /api/remux/:hash/:idx` | mp4 fragmentado em tempo real para mkv/avi |
| `GET /api/health` | status + flag `ffmpeg` |

## Estrutura

```
anime-desk/
├─ package.json
├─ server.js          # rotas HTTP, Range, remux
├─ src/
│  ├─ anilist.js      # metadados, capas, home e pool de descoberta
│  ├─ nyaa.js         # scraping + normalização + cache
│  └─ torrents.js     # registry WebTorrent, status, GC de 45min
└─ public/
   ├─ index.html      # home, browse e modal do player
   ├─ app.js          # hero, fileiras, filtros, releases, player
   └─ style.css
```

## Notas técnicas

- O AniList responde em inglês; os títulos priorizam o romaji, que é o que os
  fansubs usam nos nomes dos torrents.
- Se o nyaa bloquear seu IP (Cloudflare/403), aponte `NYAA_BASE` para um espelho.
- Torrents com poucos seeders demoram para iniciar; o buffer cresce com os peers.
- HEVC em mp4 só toca em navegadores com suporte. O remux copia o vídeo sem
  recodificar e converte o áudio para AAC.
- Cache em `%TEMP%\anime-desk-cache`; torrents ociosos por 45 min são destruídos.
- O catálogo exibido é de responsabilidade de quem opera a instância. Torrents
  de anime licenciado continuam sujeitos às leis de direito autoral da região.
