// SPDX-License-Identifier: MIT OR Apache-2.0

/** Helpers for a search result's details view. Everything here is plain text. */

import type { FileSummary } from './bindings/FileSummary';
import type { NetworkModeKind } from './bindings/NetworkModeKind';
import type { QualityDto } from './bindings/QualityDto';
import type { TorrentDetailsDto } from './bindings/TorrentDetailsDto';
import { fileName, isPlayable, mayNotPlay, sortFiles } from './files';

/** Videos listed before "+N more". */
export const LISTED_VIDEOS = 10;

/** A torrent's files, summed up for the details view. */
export interface FilesSummary {
  videoCount: number;
  /** Size of the largest video, if there is one. */
  largestVideo: number | null;
  /** The first videos in lecture order (natural sort), at most {@link LISTED_VIDEOS}. */
  videos: FileSummary[];
  /** Videos not listed. */
  moreVideos: number;
  subtitles: FileSummary[];
  /** The other files by type, most first: `3 PDF · 2 TXT · 1 other`; empty if none. */
  others: string;
}

/** The type label of a file for the "other files" line: its extension, or `other`. */
function typeOf(path: string): string {
  const name = fileName(path);
  const dot = name.lastIndexOf('.');
  const extension = dot > 0 ? name.slice(dot + 1) : '';
  return /^[a-z0-9]{1,5}$/i.test(extension) ? extension.toUpperCase() : 'other';
}

export function summarizeFiles(files: readonly FileSummary[]): FilesSummary {
  const sorted = sortFiles(files);
  const videos = sorted.filter(isPlayable);
  const counts = new Map<string, number>();
  for (const f of sorted) {
    if (!isPlayable(f) && f.kind !== 'subtitle') {
      const type = typeOf(f.path);
      counts.set(type, (counts.get(type) ?? 0) + 1);
    }
  }
  const others = [...counts.entries()]
    // Most first, and files of no known type last.
    .sort(
      (a, b) =>
        Number(a[0] === 'other') - Number(b[0] === 'other') ||
        b[1] - a[1] ||
        a[0].localeCompare(b[0]),
    )
    .map(([type, n]) => `${String(n)} ${type}`)
    .join(' · ');
  return {
    videoCount: videos.length,
    largestVideo: videos.length === 0 ? null : Math.max(...videos.map((v) => v.length)),
    videos: videos.slice(0, LISTED_VIDEOS),
    moreVideos: Math.max(0, videos.length - LISTED_VIDEOS),
    subtitles: sorted.filter((f) => f.kind === 'subtitle'),
    others,
  };
}

/**
 * How peers are found: `2 UDP trackers · 1 HTTP tracker · 1 web seed`, and whether the
 * torrent needs Direct mode (only UDP trackers, while the network mode blocks UDP).
 */
export function trackerSummary(
  udp: number,
  http: number,
  webSeeds: number,
  udpAllowed: boolean | null,
): { text: string; needsDirect: boolean } {
  const plural = (n: number, word: string): string => `${String(n)} ${word}`;
  const parts = [
    udp > 0 ? plural(udp, 'UDP 跟踪服务器') : null,
    http > 0 ? plural(http, 'HTTP 跟踪服务器') : null,
    webSeeds > 0 ? plural(webSeeds, 'Web 种子') : null,
  ].filter((p): p is string => p !== null);
  return {
    text: parts.length === 0 ? '无跟踪服务器（节点仅来自 DHT）' : parts.join(' · '),
    needsDirect: udp > 0 && http === 0 && webSeeds === 0 && udpAllowed === false,
  };
}

/** The "plays here" verdict and why. */
export function playsVerdict(
  quality: Pick<QualityDto, 'playable' | 'container' | 'codec'>,
): string {
  const what = [quality.container, quality.codec].filter((p) => p !== null).join(', ');
  const because = what === '' ? '' : ` (${what})`;
  switch (quality.playable) {
    case 'plays':
      return `可在内置播放器播放${because}`;
    case 'likely':
      return `大概可在内置播放器播放${because}`;
    case 'unlikely':
      return `大概无法在内置播放器播放${because}：需要硬件解码器`;
    case 'needsFullPlayer':
      return mayNotPlay(what === '' ? null : what);
    default:
      return '标题未说明是否可在此播放';
  }
}

/** The sound line: `AAC: plays with sound here`, or null when the title names no audio. */
export function soundVerdict(
  quality: Pick<QualityDto, 'audio' | 'audioPlays' | 'audioConverted'>,
): string | null {
  if (quality.audio === null) {
    return null;
  }
  if (quality.audioPlays === null) {
    return `${quality.audio}: sound here unknown`;
  }
  if (quality.audioConverted) {
    return `${quality.audio}: plays with sound here, converted to stereo`;
  }
  return quality.audioPlays
    ? `${quality.audio}: plays with sound here`
    : `${quality.audio}: no sound in the built-in player`;
}

/**
 * The note beside a link that opens in the system browser, in a mode that protects TorrentPlayer's
 * own traffic: the browser does not go through that tunnel or proxy. Null in Direct mode (or while
 * the mode is unknown), where nothing changes.
 */
export function browserNote(mode: NetworkModeKind | null): string | null {
  switch (mode) {
    case 'wireGuard':
      return "将在你的浏览器中打开，不经过 TorrentPlayer 的 WireGuard 隧道。";
    case 'socks5':
      return "将在你的浏览器中打开，不经过 TorrentPlayer 的 SOCKS5 代理。";
    default:
      return null;
  }
}

/** The search service's swarm verdict in words, or null if unknown. */
export function healthLabel(health: string | null): string | null {
  switch (health) {
    case 'good':
      return '健康（10 个以上做种者）';
    case 'low':
      return 'Few seeders (1–9)';
    case 'dead':
      return '无做种者';
    default:
      return null;
  }
}

/** A date (milliseconds since 1970) as `2026-10-18`, or an empty string if it is not sane. */
export function formatDay(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms) || ms <= 0) {
    return '';
  }
  const date = new Date(ms);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString().slice(0, 10);
}

/** A piece size as `256 KiB` or `4 MiB`. */
export function formatPieceSize(bytes: number): string {
  return bytes >= 1024 * 1024 && bytes % (1024 * 1024) === 0
    ? `${String(bytes / (1024 * 1024))} MiB`
    : `${String(Math.round(bytes / 1024))} KiB`;
}

// Details already read, by result key, for the session (a torrent's metadata never changes).
const knownDetails = new Map<string, TorrentDetailsDto>();
const MAX_KNOWN = 200;

/** Details read earlier this session for a result, if any. */
export function rememberedDetails(key: string): TorrentDetailsDto | undefined {
  return knownDetails.get(key);
}

/** Keeps a result's details for the session (the most recent {@link MAX_KNOWN}). */
export function rememberDetails(key: string, details: TorrentDetailsDto): void {
  knownDetails.delete(key);
  knownDetails.set(key, details);
  for (const old of knownDetails.keys()) {
    if (knownDetails.size <= MAX_KNOWN) {
      break;
    }
    knownDetails.delete(old);
  }
}

/** `set` with `key` added, or removed if it was there. */
export function toggled(set: ReadonlySet<string>, key: string): Set<string> {
  const next = new Set(set);
  if (!next.delete(key)) {
    next.add(key);
  }
  return next;
}
