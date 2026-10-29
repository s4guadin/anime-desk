import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
let cached = null;

/**
 * Resolve o binário do ffmpeg.
 * Ordem: FFMPEG_PATH -> ffmpeg-static -> instalação do winget -> "ffmpeg" no PATH.
 */
export function ffmpegPath() {
  if (cached) return cached;

  if (process.env.FFMPEG_PATH) {
    cached = process.env.FFMPEG_PATH;
    return cached;
  }

  try {
    const bundled = require('ffmpeg-static');
    if (typeof bundled === 'string' && fs.existsSync(bundled)) {
      cached = bundled;
      return cached;
    }
  } catch {
    /* dependência opcional ausente */
  }

  if (process.platform === 'win32' && process.env.LOCALAPPDATA) {
    const packages = path.join(process.env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Packages');
    try {
      for (const dir of fs.readdirSync(packages)) {
        if (!dir.startsWith('Gyan.FFmpeg')) continue;
        const base = path.join(packages, dir);
        for (const version of fs.readdirSync(base)) {
          const exe = path.join(base, version, 'bin', 'ffmpeg.exe');
          if (fs.existsSync(exe)) {
            cached = exe;
            return cached;
          }
        }
      }
    } catch {
      /* winget ausente */
    }
  }

  cached = 'ffmpeg';
  return cached;
}
