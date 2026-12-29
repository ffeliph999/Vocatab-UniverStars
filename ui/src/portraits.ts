// ピアノロールの背景の立ち絵（portrait）。リポジトリの頭の portraits/index.json で、ボイスバンクと歌い手ごとに画像を決める。
// 画像は portraits/ からの相対パス。立ち絵が無い歌い手では何も描かない。表示・非表示と濃さは設定（theme.ts）で決める。
import { getPortraitOpacity, getShowPortrait, onThemeChange } from "./theme";

interface PortraitEntry {
  voicebank?: string;
  singer?: string;
  id?: number;
  file: string;
  aliases?: string[];
}

export interface SingerRef {
  voicebank: string;
  singer: string;
  id?: number;
}

// ページ（ui/）の 1 つ上がリポジトリの頭。相対パスなので GitHub Pages の下の階層（/<repo>/ui/）でも合う
const BASE = new URL("../portraits/", location.href);

const norm = (s: string): string => s.trim().toLowerCase().replace(/[\s_-]+/g, "");

let entries: PortraitEntry[] | null = null;
let loading: Promise<void> | null = null;
const images = new Map<string, HTMLImageElement | null>(); // null = 読めなかった
let redraw: () => void = () => undefined;

export function initPortraits(onLoad: () => void): void {
  redraw = onLoad;
  onThemeChange(() => redraw());
  loading ??= fetch(new URL("index.json", BASE), { cache: "no-cache" })
    .then((r) => (r.ok ? r.json() : null))
    .then((j) => {
      const list = Array.isArray(j) ? j : j?.portraits;
      entries = Array.isArray(list) ? list.filter((e: PortraitEntry) => e && typeof e.file === "string") : [];
    })
    .catch(() => {
      entries = [];
    })
    .then(() => redraw());
}

function findEntry(ref: SingerRef): PortraitEntry | undefined {
  if (!entries) return undefined;
  const vb = norm(ref.voicebank);
  const sg = norm(ref.singer);
  const inVb = (e: PortraitEntry) => !e.voicebank || norm(e.voicebank) === vb;
  // 1. ボイスバンク + 歌い手の名前
  let hit = entries.find((e) => inVb(e) && e.singer && norm(e.singer) === sg);
  // 2. 別名
  hit ??= entries.find((e) => inVb(e) && (e.aliases ?? []).some((a) => norm(a) === sg));
  // 3. ボイスバンク + 話者 id（名前が変わったとき）
  if (!hit && ref.id !== undefined) hit = entries.find((e) => e.voicebank && norm(e.voicebank) === vb && e.id === ref.id);
  // 4. 画像の名前が歌い手の名前と同じ（portraits/<name>.png を index.json に足した場合）
  hit ??= entries.find((e) => inVb(e) && norm(e.file.replace(/^.*\//, "").replace(/\.[^.]+$/, "")) === sg);
  return hit;
}

function imageFor(file: string): HTMLImageElement | null {
  const cached = images.get(file);
  if (cached !== undefined) return cached && cached.complete && cached.naturalWidth ? cached : null;
  const img = new Image();
  img.decoding = "async";
  images.set(file, img);
  img.onload = () => redraw();
  img.onerror = () => {
    images.set(file, null);
  };
  img.src = new URL(file, BASE).href;
  return null;
}

/** 立ち絵を、鍵盤より右・目盛りの下の範囲の右下に、高さいっぱいに（縦横比はそのまま）半透明で描く。 */
export function drawPortrait(ctx: CanvasRenderingContext2D, ref: SingerRef | null, area: { x: number; y: number; w: number; h: number }): void {
  if (!ref || !getShowPortrait() || area.w <= 0 || area.h <= 0) return;
  const e = findEntry(ref);
  if (!e) return;
  const img = imageFor(e.file);
  if (!img) return;
  const opacity = getPortraitOpacity();
  if (opacity <= 0) return;
  const margin = 6;
  const maxH = Math.max(1, area.h - margin);
  const maxW = Math.max(1, area.w * 0.6);
  const scale = Math.min(maxH / img.naturalHeight, maxW / img.naturalWidth);
  const dw = img.naturalWidth * scale;
  const dh = img.naturalHeight * scale;
  ctx.save();
  ctx.beginPath();
  ctx.rect(area.x, area.y, area.w, area.h);
  ctx.clip();
  ctx.globalAlpha = opacity;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, area.x + area.w - dw - margin, area.y + area.h - dh, dw, dh);
  ctx.restore();
}
