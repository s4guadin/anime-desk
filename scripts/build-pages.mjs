// Monta o site estático para GitHub Pages em dist-pages/.
// A API/HLS vêm do Cloudflare Worker (ANIME_DESK_API).
import { cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const publicDir = path.join(root, 'public');
const out = path.join(root, 'dist-pages');
const api = String(process.env.ANIME_DESK_API || '').trim().replace(/\/+$/, '');
const discord = String(process.env.ANIME_DESK_DISCORD || '').trim();

await rm(out, { recursive: true, force: true });
await mkdir(path.join(out, 'vendor'), { recursive: true });

// Copia tudo de public/ menos o config.js local, que é gerado abaixo.
for (const name of await readdir(publicDir)) {
  if (name === 'config.js') continue;
  await cp(path.join(publicDir, name), path.join(out, name), { recursive: true });
}

await cp(
  path.join(root, 'node_modules', 'hls.js', 'dist', 'hls.min.js'),
  path.join(out, 'vendor', 'hls.min.js'),
);

await writeFile(
  path.join(out, 'config.js'),
  `// gerado no build de Pages\nwindow.ANIME_DESK_API = ${JSON.stringify(api)};\n` +
    `window.ANIME_DESK_DISCORD = ${JSON.stringify(discord)};\n`,
);

await writeFile(path.join(out, '.nojekyll'), '');

const html = await readFile(path.join(out, 'index.html'), 'utf8');
for (const ref of ['config.js', 'vendor/hls.min.js', 'library.js', 'app.js', 'style.css']) {
  if (!html.includes(ref)) throw new Error(`index.html sem ${ref}`);
}

const expected = ['index.html', 'style.css', 'app.js', 'library.js', 'bg.svg', 'config.js', 'vendor/hls.min.js'];
const shipped = new Set(await readdir(out));
for (const name of expected) {
  if (!name.includes('/') && !shipped.has(name)) throw new Error(`dist-pages sem ${name}`);
}

console.log(`dist-pages pronto (API=${api || 'mesma origem'})`);
