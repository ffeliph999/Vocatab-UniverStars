// pip!Synthesizer の .chrproject（JSON）の読み込み。ブラウザだけで読む。
//   {"format":"chrproject","version":2,"name","tempo","beats_per_bar","engine":{…},"tracks":[…]}
//   トラック: name・singer_name・color・volume（0〜1.5）・pan（−1〜1）・mute・solo・track_type（"song" か "talk"）・
//            notes: [{start, length（4 分音符 = 1 拍）, pitch（MIDI）, lyric, phonemes?, cons?}]・pitch: [[拍, セント], …]（描いたピッチの線）
//   version 1 はトラックが無く、notes と singer_name がプロジェクトの直下にある。
//   歌詞は UST と同じ正規化（連続音・音高や数字の接尾辞・カタカナ）。休符の歌詞の音符は入れない。
//   話し声のトラック（talk）とエンジンの設定（engine）は読まない。

import { t as tx } from "./i18n";
import { normalizeUstLyric, type ScoreResult, type ScoreTrack } from "./score";
import { importPitch } from "./pitchimport";

const TPQ = 480;

export interface ChrTrack extends ScoreTrack {
  color?: string;
  mute?: boolean;
  solo?: boolean;
  /** 音量（dB）。chrproject の volume は倍率なので dB に直す */
  gain?: number;
  pan?: number;
}

export interface ChrResult extends ScoreResult {
  tracks: ChrTrack[];
  /** プロジェクトの名前（ファイルの中の name） */
  name?: string;
}

interface ChrNote { start?: number; length?: number; pitch?: number; lyric?: unknown }
interface ChrTrackDoc {
  name?: string; color?: string; volume?: number; pan?: number; mute?: boolean; solo?: boolean;
  track_type?: string; notes?: ChrNote[]; pitch?: unknown;
}
interface ChrDoc {
  format?: string; version?: number; name?: string; tempo?: number; beats_per_bar?: number;
  tracks?: ChrTrackDoc[]; notes?: ChrNote[]; singer_name?: string;
}

export function parseChrProject(text: string): ChrResult {
  let doc: ChrDoc;
  try {
    doc = JSON.parse(text.replace(/^\uFEFF/, "")) as ChrDoc;
  } catch {
    throw new Error(tx(".chrproject として読めません（JSON が壊れています）"));
  }
  if (!doc || typeof doc !== "object" || doc.format !== "chrproject") {
    throw new Error(tx(".chrproject として読めません（format が chrproject ではありません）"));
  }
  const warnings: string[] = [];
  if (Number(doc.version ?? 1) > 2) {
    warnings.push(tx("新しい形式の .chrproject（version {v}）なので、読めない所があるかもしれません", { v: String(doc.version) }));
  }
  const bpm = Number(doc.tempo) > 0 ? Number(doc.tempo) : 120;
  const src: ChrTrackDoc[] = Array.isArray(doc.tracks) ? doc.tracks
    : Array.isArray(doc.notes) ? [{ name: doc.name, notes: doc.notes }] : [];
  if (!Array.isArray(doc.tracks) && !Array.isArray(doc.notes)) throw new Error(tx(".chrproject にトラックがありません"));
  const tracks: ChrTrack[] = [];
  let talk = 0;
  let rests = 0;
  let pitched = 0;
  src.forEach((t, i) => {
    if (t.track_type === "talk") {
      talk++;
      return;
    }
    const notes: ScoreTrack["notes"] = [];
    for (const n of [...(t.notes ?? [])].sort((a, b) => Number(a.start) - Number(b.start))) {
      const start = Number(n.start);
      const length = Number(n.length);
      const pitch = Number(n.pitch);
      if (!Number.isFinite(start) || !(length > 0) || !(pitch > 0)) continue;
      const u = normalizeUstLyric(String(n.lyric ?? ""));
      if (u.rest || u.breath) {
        rests++;
        continue;
      }
      notes.push({ onset: Math.round(start * TPQ), dur: Math.max(1, Math.round(length * TPQ)), pitch: Math.round(pitch),
                   lyric: u.lyric.trim() || "-" });
    }
    if (!notes.length) return;
    const tr: ChrTrack = { name: String(t.name ?? "").trim() || "Track" + (i + 1), notes };
    if (typeof t.color === "string" && /^#[0-9a-f]{6}$/i.test(t.color)) tr.color = t.color;
    if (t.mute) tr.mute = true;
    if (t.solo) tr.solo = true;
    const vol = Number(t.volume ?? 1);
    if (Number.isFinite(vol) && vol !== 1) tr.gain = vol > 0 ? Math.round(20 * Math.log10(vol) * 10) / 10 : -60;
    const pan = Number(t.pan ?? 0);
    if (Number.isFinite(pan) && pan !== 0) tr.pan = Math.max(-1, Math.min(1, pan));
    if (Array.isArray(t.pitch) && t.pitch.length >= 2) {
      const raw = (t.pitch as unknown[]).filter((p): p is [number, number] => Array.isArray(p) && p.length >= 2)
        .map((p) => [Number(p[0]) * TPQ, Number(p[1])] as [number, number]);
      const pit = importPitch(notes, raw, bpm);
      if (pit) {
        tr.params = { pitchDelta: pit.curve };
        for (const k of pit.traced) { notes[k].iMod = 0; notes[k].vMod = 0; }
        pitched++;
      }
    }
    tracks.push(tr);
  });
  if (talk) warnings.push(tx("話し声のトラック {n} 個は読み込みません", { n: talk }));
  if (rests) warnings.push(tx("休符の歌詞の音符 {n} 個を飛ばしました", { n: rests }));
  if (pitched) warnings.push(tx("ピッチの線を取り込みました（{n} トラック）", { n: pitched }));
  const bpb = Number(doc.beats_per_bar);
  return { bpm, tracks, warnings, ...(bpb >= 1 && bpb <= 16 ? { beatsPerBar: Math.round(bpb) } : {}),
           ...(typeof doc.name === "string" && doc.name.trim() ? { name: doc.name.trim() } : {}) };
}
