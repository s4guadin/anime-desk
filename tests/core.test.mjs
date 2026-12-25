import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createAnimefire,
  safeId,
  safeAudio,
  titleOf,
  yearOf,
  normalizeCard,
  normalizeHero,
  normalizeRowItem,
  publicEpisode,
  proxyRef,
  rewritePlaylist,
  resolveStreamTarget,
  isPlaylistTarget,
  upstreamRequestHeaders,
} from '../shared/animefire-core.js';

function jsonResponse(payload, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload,
    text: async () => JSON.stringify(payload),
  };
}

/* ---------- regras puras ---------- */

test('safeId e safeAudio aceitam ids do provedor e recusam travessia', () => {
  assert.equal(safeId('abc_123-XYZ'), true);
  assert.equal(safeId('../etc'), false);
  assert.equal(safeId(''), false);
  assert.equal(safeId('a'.repeat(49)), false);
  assert.equal(safeAudio('dublado'), true);
  assert.equal(safeAudio('legendado'), true);
  assert.equal(safeAudio('a/b'), false);
  assert.equal(safeAudio(''), false);
});

test('titleOf e yearOf', () => {
  assert.equal(titleOf({ BR: 'PT', US: 'EN' }), 'PT');
  assert.equal(titleOf({ US: 'EN' }), 'EN');
  assert.equal(titleOf({}, 'fallback'), 'fallback');
  assert.equal(titleOf(null, 'x'), 'x');
  assert.equal(yearOf('2024-03-01'), 2024);
  assert.equal(yearOf('1800-01-01'), null);
  assert.equal(yearOf(null), null);
});

test('normalizeCard, normalizeHero e normalizeRowItem', () => {
  const card = normalizeCard({
    id: 'a1',
    titles: { BR: 'Título' },
    audio: 'dublado',
    status: 'airing',
    published_at: '2023-07-01',
    poster_src: 'p.jpg',
    poster_srcset: 'ps.jpg',
    most_liked: 1,
  });
  assert.equal(card.kind, 'anime');
  assert.equal(card.title, 'Título');
  assert.equal(card.year, 2023);
  assert.equal(card.mostLiked, true);
  assert.equal(card.coverSet, 'ps.jpg');

  const hero = normalizeHero({ id: 'a1', titles: {}, synopsis: 'sin', backdrop_src: 'b.jpg', first_episode: { id: 'e1' } });
  assert.equal(hero.synopsis, 'sin');
  assert.equal(hero.backdrop, 'b.jpg');
  assert.deepEqual(hero.firstEpisode, { id: 'e1' });

  const ep = normalizeRowItem({ id: 'e9', titles: { BR: 'X' }, created_at: '2024-01-01', season: 2, number: 9 });
  assert.equal(ep.kind, 'episode');
  assert.equal(ep.season, 2);
  assert.equal(ep.number, 9);

  const anime = normalizeRowItem({ id: 'a2', titles: { BR: 'Y' }, published_at: '2020-01-01' });
  assert.equal(anime.kind, 'anime');
});

test('publicEpisode troca a URL do CDN pelo caminho do proxy', () => {
  const ep = {
    id: 'ep1',
    streams: [
      { audio: 'dublado', offline: false, qualities: ['720p'], upstream: 'https://cdn.example/i/tok/master.m3u8' },
      { audio: 'legendado', offline: true, qualities: [], upstream: '' },
    ],
  };
  const out = publicEpisode(ep);
  assert.equal(out.streams[0].src, '/api/animefire/hls/ep1/dublado');
  assert.equal(out.streams[1].src, null);
  assert.equal(publicEpisode(null), null);
});

test('resolveStreamTarget: master, mesmo diretório, host errado, http, inválido', () => {
  const upstream = 'https://cdn.example/i/abc/master.m3u8';

  const plain = resolveStreamTarget(upstream, null);
  assert.equal(plain.ok, true);
  assert.equal(plain.target.href, upstream);
  assert.equal(plain.tokenDir, '/i/abc/');

  const same = resolveStreamTarget(upstream, 'https://cdn.example/i/abc/720p/seg.ts');
  assert.equal(same.ok, true);
  assert.equal(same.target.pathname, '/i/abc/720p/seg.ts');

  const otherHost = resolveStreamTarget(upstream, 'https://evil.example/i/abc/seg.ts');
  assert.deepEqual(otherHost, { ok: false, status: 403, error: 'fora do diretório do stream' });

  const otherDir = resolveStreamTarget(upstream, 'https://cdn.example/i/xyz/seg.ts');
  assert.equal(otherDir.ok, false);
  assert.equal(otherDir.status, 403);

  const http = resolveStreamTarget(upstream, 'http://cdn.example/i/abc/seg.ts');
  assert.equal(http.ok, false);
  assert.equal(http.status, 403);

  const invalid = resolveStreamTarget(upstream, ':::');
  assert.equal(invalid.ok, false);
  assert.equal(invalid.status, 400);

  const badUpstream = resolveStreamTarget('não-é-url', null);
  assert.equal(badUpstream.ok, false);
  assert.equal(badUpstream.status, 502);
});

test('proxyRef e rewritePlaylist reescrevem URIs e preservam fora do diretório', () => {
  const base = new URL('https://cdn.example/i/abc/master.m3u8');
  const tokenDir = '/i/abc/';

  const inside = proxyRef(new URL('https://cdn.example/i/abc/720p/seg.ts'), base, tokenDir, 'ep1', 'dublado');
  assert.equal(
    inside,
    '/api/animefire/hls/ep1/dublado?u=' + encodeURIComponent('https://cdn.example/i/abc/720p/seg.ts'),
  );

  const outside = proxyRef(new URL('https://other.example/x.ts'), base, tokenDir, 'ep1', 'dublado');
  assert.equal(outside, 'https://other.example/x.ts');

  const playlist = [
    '#EXTM3U',
    '#EXT-X-STREAM-INF:BANDWIDTH=800000',
    '720p/index.m3u8',
    '#EXT-X-MAP:URI="init.mp4"',
    '#EXTINF:10,',
    'seg-1.ts',
    '',
    'https://other.example/seg-2.ts',
  ].join('\n');

  const out = rewritePlaylist(playlist, base, base, tokenDir, 'ep1', 'dublado');
  assert.match(out, /^#EXTM3U/);
  assert.match(out, /hls\/ep1\/dublado\?u=https%3A%2F%2Fcdn\.example%2Fi%2Fabc%2F720p%2Findex\.m3u8/);
  assert.match(out, /#EXT-X-MAP:URI="\/api\/animefire\/hls\/ep1\/dublado\?u=https%3A%2F%2Fcdn\.example%2Fi%2Fabc%2Finit\.mp4"/);
  assert.match(out, /\nhttps:\/\/other\.example\/seg-2\.ts/);
});

test('isPlaylistTarget e upstreamRequestHeaders', () => {
  const target = new URL('https://cdn.example/i/abc/master.m3u8');
  assert.equal(isPlaylistTarget(target, ''), true);
  assert.equal(isPlaylistTarget(new URL('https://cdn.example/i/abc/x.ts'), 'video/mp2t'), false);
  assert.equal(isPlaylistTarget(new URL('https://cdn.example/i/abc/x'), 'application/vnd.apple.mpegurl'), true);

  const headers = upstreamRequestHeaders({ site: 'https://animefire.one', userAgent: 'UA', range: 'bytes=0-99' });
  assert.deepEqual(headers, {
    'User-Agent': 'UA',
    Accept: '*/*',
    Referer: 'https://animefire.one/',
    Origin: 'https://animefire.one',
    Range: 'bytes=0-99',
  });
  assert.equal('Range' in upstreamRequestHeaders({ site: 's', userAgent: 'u' }), false);
});

/* ---------- cliente com fetch stub ---------- */

test('home normaliza hero, fileiras e gêneros e usa cache', async () => {
  const calls = [];
  const html = { id: 'h1', titles: { BR: 'Destaque' }, synopsis: 'sin', poster_src: 'p.jpg', backdrop_src: 'b.jpg', published_at: '2024-01-02', first_episode: { id: 'e1', season: 1, number: 1 } };
  const epCard = { id: 'e9', titles: { BR: 'Ep anime' }, created_at: '2024-02-02', season: 2, number: 9, poster_src: 'c.jpg' };
  const anCard = { id: 'a2', titles: { BR: 'Anime 2' }, poster_src: 'c2.jpg', published_at: '2022-05-05' };
  const fetchImpl = async (url) => {
    calls.push(String(url));
    if (String(url).startsWith('https://api.animefire.one/home')) {
      return jsonResponse({ data: { hero: { items: [html] }, carousels: [{ key: 'new', title: 'Novos', sub: 'sub', items: [epCard, anCard] }] } });
    }
    if (String(url).startsWith('https://api.animefire.one/animes?page=1')) {
      return jsonResponse({ meta: { genres: ['Ação', 'Comédia'] } });
    }
    if (String(url).startsWith('https://api.animefire.one/animes/filmes?page=1')) {
      return jsonResponse({ data: [{ id: 'f1', titles: { BR: 'Filme 1' }, poster_src: 'f.jpg', published_at: '2020-01-01' }] });
    }
    throw new Error(`url inesperada: ${url}`);
  };

  const client = createAnimefire({ api: 'https://api.animefire.one/', site: 'https://animefire.one', fetchImpl, retryDelay: 0 });
  const data = await client.home();

  assert.equal(data.hero.length, 1);
  assert.equal(data.hero[0].title, 'Destaque');
  assert.equal(data.hero[0].backdrop, 'b.jpg');
  assert.deepEqual(data.hero[0].firstEpisode, { id: 'e1', season: 1, number: 1 });

  const newRow = data.rows.find((row) => row.key === 'new');
  assert.ok(newRow, 'fileira da API presente');
  assert.equal(newRow.items[0].kind, 'episode');
  assert.equal(newRow.items[0].number, 9);
  assert.equal(newRow.items[1].kind, 'anime');

  for (const key of ['decade-2000', 'decade-2010', 'decade-1990', 'decade-1980', 'decade-classic']) {
    const row = data.rows.find((entry) => entry.key === key);
    assert.ok(row, `fileira ${key} presente`);
    assert.ok(row.items.length > 0, `fileira ${key} com itens`);
    assert.equal(row.items[0].kind, 'anime');
    assert.equal(row.items[0].coverSet, '', 'dataset compacto sem srcset');
  }

  const filmesRow = data.rows.find((row) => row.key === 'filmes');
  assert.ok(filmesRow, 'fileira Filmes presente');
  assert.equal(filmesRow.items[0].title, 'Filme 1');

  assert.deepEqual(data.genres, ['Ação', 'Comédia']);
  assert.equal(calls.length, 3);

  await client.home();
  assert.equal(calls.length, 3, 'segunda chamada sai do cache');
});

test('home falha quando /home vem vazio e tenta de novo ao falhar', async () => {
  let hits = 0;
  const client = createAnimefire({
    fetchImpl: async (url) => {
      if (String(url).startsWith('https://api.animefire.one/home')) {
        hits += 1;
        return jsonResponse({}, 200);
      }
      return jsonResponse({}, 200);
    },
    retryDelay: 0,
  });
  await assert.rejects(() => client.home(), /resposta vazia/);
  assert.equal(hits, 1);
});

test('browse monta a query certa, pagina e devolve lista vazia em 404', async () => {
  const seen = [];
  const fetchImpl = async (url) => {
    seen.push(String(url));
    if (String(url).includes('q=nada')) return jsonResponse(null, 404);
    if (String(url).includes('/animes/pesquisar')) {
      return jsonResponse({
        data: [{ id: 'a1', titles: { BR: 'Busca' }, poster_src: 'p.jpg', published_at: '2024-01-01' }],
        meta: { current_page: 2, last_page: 5, total: 42, genres: ['Ação'] },
      });
    }
    return jsonResponse(null, 404);
  };

  const client = createAnimefire({ fetchImpl, retryDelay: 0 });
  const out = await client.browse({ q: 'naruto', genre: 'Ação', audio: 'dublado', page: 2 });

  assert.equal(seen[0], 'https://api.animefire.one/animes/pesquisar?page=2&v=3&q=naruto&genre=A%C3%A7%C3%A3o&audio=dublado');
  assert.equal(out.total, 42);
  assert.equal(out.pages, 5);
  assert.equal(out.results[0].title, 'Busca');

  const empty = await client.browse({ q: 'nada', page: 1 });
  assert.equal(empty.total, 0);
  assert.equal(empty.pages, 0);
  assert.deepEqual(empty.results, []);
});

test('anime normaliza ficha, temporadas e episódios', async () => {
  const fetchImpl = async (url) => {
    if (String(url) === 'https://api.animefire.one/anime/abc?v=3') {
      return jsonResponse({
        data: {
          hero: {
            id: 'abc',
            titles: { BR: 'Ficha', JP: 'Ficha JP' },
            synopsis: 'sin',
            audio: 'dublado',
            status: 'completed',
            score: 8.5,
            age_rating: '14',
            genres: ['Ação'],
            published_at: '2021-04-01',
            poster_src: 'p.jpg',
            backdrop_src: 'b.jpg',
            trailer: 't',
          },
          seasons: [{ number: 1, title: 'T1', first_episode_number: 1 }],
          episodes: [
            { id: 'e1', number: 1, title: 'Piloto', still_src: 's.jpg', created_at: '2021-04-02' },
            { id: 'e2', season: 2, number: 1, title: 'Volta', still_src: '' },
          ],
        },
      });
    }
    return jsonResponse(null, 404);
  };

  const client = createAnimefire({ fetchImpl, retryDelay: 0 });
  const data = await client.anime('abc');
  assert.equal(data.title, 'Ficha');
  assert.equal(data.score, 8.5);
  assert.equal(data.year, 2021);
  assert.equal(data.episodes.length, 2);
  assert.equal(data.episodes[0].season, 1);
  assert.equal(data.episodes[1].season, 2);
  assert.equal(data.episodes[0].still, 's.jpg');
  assert.equal(data.episodes[1].title, 'Volta');

  assert.equal(await client.anime('nao-existe'), null);
});

test('episode normaliza streams e nextEpisode; publicEpisode aponta o proxy', async () => {
  const fetchImpl = async (url) => {
    if (String(url) === 'https://api.animefire.one/episode/e1?v=3') {
      return jsonResponse({
        data: {
          id: 'e1',
          title: 'Piloto',
          anime: { id: 'abc', titles: { BR: 'Ficha' }, poster_src: 'p.jpg' },
          season: 1,
          number: 1,
          audio: 'dublado',
          streams: [
            { audio: 'dublado', url: 'https://cdn.example/i/tok/master.m3u8', is_offline: false, is_mtl: false, qualities: ['720p'] },
            { audio: 'legendado', url: 'https://cdn.example/i/tok2/master.m3u8', is_offline: true },
          ],
          nextEpisode: { id: 'e2', season: 1, number: 2, title: 'Dois', audio: 'dublado' },
        },
      });
    }
    return jsonResponse(null, 404);
  };

  const client = createAnimefire({ fetchImpl, retryDelay: 0 });
  const ep = await client.episode('e1');
  assert.equal(ep.anime.id, 'abc');
  assert.equal(ep.anime.title, 'Ficha');
  assert.equal(ep.streams[0].offline, false);
  assert.equal(ep.streams[1].offline, true);
  assert.deepEqual(ep.nextEpisode, { id: 'e2', season: 1, number: 2, title: 'Dois', audio: 'dublado' });

  const pub = client.publicEpisode(ep);
  assert.equal(pub.streams[0].src, '/api/animefire/hls/e1/dublado');
  assert.equal(pub.streams[1].src, null);
});

test('getJson tenta 3 vezes e desiste com erro do provedor', async () => {
  let hits = 0;
  const flaky = async (url) => {
    if (String(url).includes('/animes')) return jsonResponse({ meta: { genres: [] } });
    hits += 1;
    if (hits < 3) return jsonResponse({}, 500);
    return jsonResponse({ data: { hero: { items: [] }, carousels: [] }, meta: { genres: [] } });
  };
  const client = createAnimefire({ fetchImpl: flaky, retryDelay: 0 });
  const home = await client.home();
  assert.equal(home.hero.length, 0);
  assert.equal(hits, 3);

  let always = 0;
  const broken = createAnimefire({
    fetchImpl: async () => {
      always += 1;
      return jsonResponse({}, 500);
    },
    retryDelay: 0,
  });
  await assert.rejects(() => broken.home(), /animefire respondeu HTTP 500/);
  assert.ok(always >= 3);
});

test('clearCache força nova busca', async () => {
  let hits = 0;
  const fetchImpl = async (url) => {
    hits += 1;
    if (String(url).includes('/home')) return jsonResponse({ data: { hero: { items: [] }, carousels: [] } });
    return jsonResponse({ meta: { genres: ['X'] } });
  };
  const client = createAnimefire({ fetchImpl, retryDelay: 0 });
  await client.home();
  const before = hits;
  client.clearCache();
  await client.home();
  assert.equal(hits, before + 3);
});
