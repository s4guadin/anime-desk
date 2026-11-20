import { JSDOM } from "jsdom";
import fs from "node:fs";
const html = fs.readFileSync("public/index.html", "utf8");
const appjs = fs.readFileSync("public/app.js", "utf8");
const HASH = "a".repeat(40);
const rel = (t, seeds) => ({ title: t, magnet: "magnet:?xt=urn:btih:" + HASH, seeders: seeds, leechers: 1, size: "1.1 GiB", date: "2026-09-25 08:27", url: "u", infoHash: HASH + seeds });
const canned = {
  "/api/health": { ok: true, ffmpeg: true }, "/api/home": { hero: [], sections: [], genres: [] },
  "/api/anime/1": { id: 1, title: "Serie", titleRomaji: "Serie", cover: "c.jpg", genres: [], description: "", episodes: 3, episodeTitles: [], seasonOffsets: {} },
  "/api/episodes/1/seasons": { seasons: {} },
  "/api/search": { results: [rel("[A] Serie S01E01 1080p.mkv", 12), rel("[B] Serie S01E01 720p.mkv", 140), rel("[A] Serie S01E02 1080p.mkv", 30)] },
  "/api/open": { infoHash: HASH },
  [`/api/status/${HASH}`]: { state: "ready", peers: 4, files: [{ idx: 0, name: "Serie S01E01.mkv", length: 1000000, progress: 0.3, ext: "mkv" }] },
  [`/api/subs/${HASH}/0`]: { tracks: [] },
  [`/api/remux/${HASH}/0/prepare`]: { state: "running", percent: 5 },
};
const dom = new JSDOM(html, { url: "http://127.0.0.1:3000/", runScripts: "outside-only", pretendToBeVisual: true });
const { window } = dom; window.scrollTo = () => {};
window.fetch = async (u) => { const k = String(u).split("?")[0]; const b = canned[k] ?? { titles: {} }; return { ok: true, status: 200, json: async () => b, text: async () => "" }; };
window.eval(appjs);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
await wait(40);
const doc = window.document;
window.openAnime({ id: 1, title: "Serie", titleRomaji: "Serie", cover: "c.jpg", genres: [], description: "", episodes: 3 });
await wait(300);
console.log("cards:", [...doc.querySelectorAll(".ep-card .ep-label")].map((n) => n.textContent).join(" "));
doc.querySelectorAll(".ep-card")[0].dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
await wait(400);
console.log("player aberto:", !doc.querySelector("#player").classList.contains("hidden"));
console.log("titulo:", doc.querySelector("#player-title").textContent);
console.log("video src:", doc.querySelector("#video").getAttribute("src") || doc.querySelector("#video").src);
console.log("detalhe atras:", !doc.querySelector("#episode-detail").classList.contains("hidden"), "| linhas:", doc.querySelectorAll("#episode-releases .release").length);
console.log("status:", doc.querySelector("#player-status").textContent);
