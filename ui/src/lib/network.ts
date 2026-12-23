// SPDX-License-Identifier: MIT OR Apache-2.0

/**
 * The network indicator's reading of the backend's network status: a tone and a short label for
 * the footer and the player's status line, the lines of its tooltip, and the subscription that
 * keeps it current (`network_status` once, then every `network-status` event).
 */

import type { IncomingPeersStatus } from './bindings/IncomingPeersStatus';
import { follow } from './follow';
import type { NetworkModeKind } from './bindings/NetworkModeKind';
import {
  NETWORK_STATUS_EVENT,
  PUBLIC_IP_EVENT,
  networkStatus,
  publicIp,
  type NetworkStatus,
  type PublicIp,
} from './ipc';

/** Gray (direct), green (protected), yellow (checking), or red (blocked or failed). */
export type NetworkTone = 'direct' | 'protected' | 'pending' | 'blocked';

export interface NetworkSummary {
  tone: NetworkTone;
  /** For example `Protected · 10.64.0.1` or `Kill switch: traffic blocked (…)`. */
  label: string;
  /** Lines for the tooltip: mode, endpoint, uptime, the latest events. */
  details: string[];
}

export const MODE_NAMES: Record<NetworkModeKind, string> = {
  direct: '直连（无 VPN 或代理）',
  socks5: 'SOCKS5 代理',
  wireGuard: 'WireGuard',
};

/** Events shown in the tooltip. */
const TOOLTIP_EVENTS = 3;

/** `10.64.0.1:1080` → `10.64.0.1`, `[::1]:1080` → `::1`; anything else unchanged. */
export function hostOf(endpoint: string): string {
  const bracketed = /^\[([^\]]+)\]:\d+$/.exec(endpoint);
  if (bracketed?.[1] !== undefined) {
    return bracketed[1];
  }
  const plain = /^([^:]+):\d+$/.exec(endpoint);
  return plain?.[1] ?? endpoint;
}

/** `45 s` → `under a minute`, then `12 min`, `2 h 5 min`, `3 d 4 h`. */
export function formatUptime(ms: number): string {
  const minutes = Math.floor(Math.max(0, ms) / 60_000);
  if (minutes < 1) {
    return '不到一分钟';
  }
  if (minutes < 60) {
    return `${String(minutes)} 分钟`;
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return `${String(hours)} 小时 ${String(minutes % 60)} 分钟`;
  }
  return `${String(Math.floor(hours / 24))} 天 ${String(hours % 24)} 小时`;
}

function clock(ms: number): string {
  return new Date(ms).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

/** Where protected traffic goes, for the label: the proxy's host or the WireGuard endpoint. */
function protectedVia(status: NetworkStatus): string {
  if (status.endpoint === null) {
    return MODE_NAMES[status.mode];
  }
  return status.mode === 'socks5' ? hostOf(status.endpoint) : status.endpoint;
}

/** What the indicator shows for `status` at time `nowMs`. */
export function describeNetwork(status: NetworkStatus, nowMs: number): NetworkSummary {
  const state = status.state;
  let tone: NetworkTone;
  let label: string;
  switch (state.kind) {
    case 'direct':
      tone = 'direct';
      label = '直连 · 无 VPN';
      break;
    case 'connected':
      tone = 'protected';
      label = `已保护 · ${protectedVia(status)}`;
      break;
    case 'connecting':
      tone = 'pending';
      label = '连接中…';
      break;
    case 'reconnecting':
      tone = 'pending';
      label = '重新连接中…';
      break;
    case 'killSwitchActive':
      tone = 'blocked';
      label = `网络熔断：流量已阻止（${state.reason}）`;
      break;
    case 'error':
      tone = 'blocked';
      // Direct mode has nothing to fail: the backend is holding traffic until the user confirms
      // a settings change (the removed VPN adapter mode).
      label =
        status.mode === 'direct'
          ? `流量已阻止：${state.reason}`
          : `网络错误：${state.reason}`;
      break;
    case 'disconnected':
      tone = 'blocked';
      label = '网络已停止 · 流量已阻止';
      break;
  }

  const details = [`模式：${MODE_NAMES[status.mode]}`];
  if (status.endpoint !== null) {
    details.push(`端点：${status.endpoint}`);
  }
  if (status.connectedSinceMs !== null) {
    details.push(`已连接 ${formatUptime(nowMs - status.connectedSinceMs)}`);
  }
  if (status.killSwitchEngaged) {
    details.push('网络熔断：在连接恢复前会阻止种子流量。');
  } else if (status.mode !== 'direct' && !status.udpAllowed) {
    details.push('此模式下 DHT 与 UDP 跟踪服务器已关闭。');
  }
  const recent = status.events.slice(-TOOLTIP_EVENTS).reverse();
  if (recent.length > 0) {
    details.push('', ...recent.map((e) => `${clock(e.atMs)}  ${e.message}`));
  }
  return { tone, label, details };
}

/** Whether torrent traffic is blocked because a protected mode is not connected. */
export function trafficPaused(status: NetworkStatus | null): boolean {
  return status !== null && status.killSwitchEngaged;
}

/**
 * What the player says instead of "Buffering…" when the kill switch is the reason, or null
 * when traffic is not blocked.
 */
export function pausedMessage(status: NetworkStatus | null): string | null {
  if (status === null || !trafficPaused(status)) {
    return null;
  }
  if (status.state.kind === 'connecting') {
    return '正在连接 VPN 或代理…';
  }
  return status.mode === 'direct'
    ? '流量已阻止——请在「设置 → 网络与 VPN」中选择连接方式'
    : 'VPN/代理已断开——下载被阻止，直到重新连接';
}

/**
 * The banner above the queue while torrent traffic is blocked, or null when it is not: rows
 * would otherwise say "Finding peers…" with no hint why.
 */
export function queueBlockedNotice(status: NetworkStatus | null): string | null {
  if (status === null || !trafficPaused(status)) {
    return null;
  }
  return status.mode === 'direct'
    ? '在你于「网络与 VPN」设置中选择连接方式前，下载会被阻止。'
    : '下载已阻止：VPN 或代理未连接。重新连接后会自动继续。';
}

/**
 * Calls `onStatus` with the current network status and then with every change, until the
 * returned function is called.
 */
export function followNetwork(onStatus: (status: NetworkStatus) => void): () => void {
  return follow(NETWORK_STATUS_EVENT, onStatus, networkStatus);
}

/** An address with every digit hidden, keeping its shape: `•••.•••.•••.•••`, `••••:••••:…`. */
export function maskIp(address: string): string {
  if (address.includes(':')) {
    return '••••:••••:…';
  }
  return address
    .split('.')
    .map(() => '•••')
    .join('.');
}

/**
 * The public addresses for the status bar: `short` (the IPv4 address, or the IPv6 one without
 * IPv4) and tooltip lines with both and when they were checked. With `hidden`, the addresses
 * are masked (for screen sharing and demos).
 */
export function describePublicIp(
  ip: PublicIp,
  nowMs: number,
  hidden = false,
): { short: string; details: string[] } {
  const ago = Math.max(0, Math.round((nowMs - ip.checkedAtMs) / 60_000));
  const show = (address: string | null): string =>
    address === null ? '无' : hidden ? maskIp(address) : address;
  return {
    short: show(ip.ipv4 ?? ip.ipv6 ?? ip.ip),
    details: [
      `公网 IPv4：${show(ip.ipv4)}`,
      `公网 IPv6：${show(ip.ipv6)}`,
      `通过 ${ip.service} 检查：${ago === 0 ? '刚刚' : `${String(ago)} 分钟前`}`,
    ],
  };
}

/**
 * Follows the status bar's public addresses (null while unknown, blocked, or turned off).
 * Returns a function that stops following.
 */
export function followPublicIp(onIp: (ip: PublicIp | null) => void): () => void {
  return follow(PUBLIC_IP_EVENT, onIp, publicIp);
}

/**
 * What the incoming-peers setting does in each mode: where TorrentPlayer listens, and what the user
 * may need to do for peers to reach it.
 */
export const INCOMING_HELP: Record<NetworkModeKind, string> = {
  direct:
    '在所有网络接口上监听，因此防火墙可能会询问是否允许 TorrentPlayer。在路由器后面请转发端口或开启 UPnP。',
  socks5:
    'SOCKS5 代理下不可用：它无法接受入站连接，因此此模式下 TorrentPlayer 完全不监听。',
  wireGuard:
    '仅在 WireGuard 隧道内监听，绝不在你自己的网络上监听。只有当你的 VPN 服务商把此端口转发到你的隧道地址时，节点才能连上。',
};

/** Whether every address is a wildcard (`0.0.0.0:6881`, `[::]:6881`). */
function everyInterface(addresses: string[]): boolean {
  return addresses.every((a) => a.startsWith('0.0.0.0:') || a.startsWith('[::]:'));
}

/** One line for the incoming-connection listener's state, for the status view. */
export function describeIncoming(status: IncomingPeersStatus): string {
  switch (status.kind) {
    case 'off':
      return '关闭';
    case 'idle':
      return `未监听：${status.reason}`;
    case 'paused':
      return '流量被阻止期间已关闭';
    case 'unsupported':
      return `不可用：${status.reason}`;
    case 'failed':
      return `无法打开端口：${status.reason}`;
    case 'listening': {
      const where = everyInterface(status.addresses)
        ? '所有接口'
        : status.addresses.join(', ');
      return `监听端口 ${String(status.port)}（${where}）${status.upnp ? ' · 已请求 UPnP' : ''}`;
    }
  }
}
