import { Readable } from 'node:stream';
import {
  createAnimefire,
  isPlaylistTarget,
  resolveStreamTarget,
  rewritePlaylist,
  upstreamRequestHeaders,
} from '../shared/animefire-core.js';

/**
 * AnimeFire (animefire.one) — único provedor do app, lado Node/Express.
 *
 * A lógica de catálogo, normalização e reescrita de playlist mora em
 * `shared/animefire-core.js` (a mesma usada pelo Worker). Aqui fica só o
 * transporte: `req`/`res` do Express e o streaming do corpo via node:stream.
 */

const provider = createAnimefire({
  api: process.env.ANIMEFIRE_API,
  site: process.env.ANIMEFIRE_SITE,
});

export const safeId = provider.safeId;
export const safeAudio = provider.safeAudio;
export const home = provider.home;
export const browse = provider.browse;
export const anime = provider.anime;
export const episode = provider.episode;
export const publicEpisode = provider.publicEpisode;

/**
 * Proxy do HLS. Sem `?u=` entrega o master do episódio; com `?u=` entrega a
 * variante/segmento, desde que continue no mesmo host e no mesmo diretório do
 * token do stream (não vira proxy aberto).
 */
export async function proxyStream(req, res, episodeId, audio) {
  if (!safeId(episodeId) || !safeAudio(audio)) {
    return res.status(400).json({ error: 'parâmetros inválidos' });
  }

  let ep;
  try {
    ep = await episode(episodeId);
  } catch (err) {
    return res.status(502).json({ error: err.message });
  }
  if (!ep) return res.status(404).json({ error: 'episódio não encontrado' });

  const stream = ep.streams.find((item) => item.audio === audio);
  if (!stream || stream.offline || !stream.upstream) {
    return res.status(404).json({ error: 'faixa indisponível' });
  }

  const resolved = resolveStreamTarget(stream.upstream, req.query.u);
  if (!resolved.ok) return res.status(resolved.status).json({ error: resolved.error });
  const { base, tokenDir, target } = resolved;

  const headers = upstreamRequestHeaders({
    site: provider.site,
    userAgent: provider.userAgent,
    range: req.headers.range,
  });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20_000);
  res.on('close', () => controller.abort());

  let upstream;
  try {
    upstream = await fetch(target, { headers, redirect: 'follow', signal: controller.signal });
  } catch (err) {
    clearTimeout(timer);
    return res.status(502).json({ error: `cdn: ${err.message}` });
  }
  clearTimeout(timer);

  if (!upstream.ok) {
    return res.status(upstream.status === 404 ? 404 : 502).json({
      error: `cdn respondeu HTTP ${upstream.status}`,
    });
  }

  if (isPlaylistTarget(target, upstream.headers.get('content-type'))) {
    const text = await upstream.text();
    res.set('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
    res.set('Cache-Control', 'no-store');
    return res.status(200).send(rewritePlaylist(text, target, base, tokenDir, episodeId, audio));
  }

  res.status(upstream.status);
  res.set('Content-Type', upstream.headers.get('content-type') || 'application/octet-stream');
  res.set('Cache-Control', 'no-store');
  for (const name of ['content-length', 'content-range', 'accept-ranges']) {
    const value = upstream.headers.get(name);
    if (value) res.set(name, value);
  }

  if (!upstream.body) return res.end();
  const body = Readable.fromWeb(upstream.body);
  body.on('error', () => res.destroy());
  body.pipe(res);
}
