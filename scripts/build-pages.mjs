// Monta o site estático para GitHub Pages em dist-pages/.
// A API/HLS vêm do Cloudflare Worker (ANIME_DESK_API).
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'dist-pages');
const api = String(process.env.ANIME_DESK_API || '').trim().replace(/\/+$/, '');

await rm(out, { recursive: true, force: true });
await mkdir(path.join(out, 'vendor'), { recursive: true });

for (const name of ['index.html', 'style.css', 'app.js']) {
  await cp(path.join(root, 'public', name), path.join(out, name));
}

await cp(
  path.join(root, 'node_modules', 'hls.js', 'dist', 'hls.min.js'),
  path.join(out, 'vendor', 'hls.min.js'),
);

await writeFile(
  path.join(out, 'config.js'),
  `// gerado no build de Pages\nwindow.ANIME_DESK_API = ${JSON.stringify(api)};\n`,
);

await writeFile(path.join(out, '.nojekyll'), '');

const html = await readFile(path.join(out, 'index.html'), 'utf8');
if (!html.includes('config.js') || !html.includes('vendor/hls.min.js')) {
  throw new Error('index.html sem config.js ou vendor/hls.min.js');
}

console.log(`dist-pages pronto (API=${api || 'mesma origem'})`);
