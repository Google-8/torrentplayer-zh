// SPDX-License-Identifier: MIT OR Apache-2.0

/**
 * The notice shown while `network.hold` is set: the backend loaded settings without knowing the
 * connection the user chose, so while the mode is Direct it holds all traffic. That happens
 * after an update from the VPN adapter mode (removed in 0.3.0), and when `settings.json` (or its
 * network settings) could not be read. The notice shows in Settings → Network & VPN and beside
 * the status bar's network indicator until it is dismissed, which clears the hold and lets
 * Direct connect.
 */

import type { NetworkHold } from './bindings/NetworkHold';
import type { NetworkSettings } from './bindings/NetworkSettings';
import { updateSettings } from './ipc';

/** What changed and what to do instead, after an update from the VPN adapter mode. */
export const REMOVED_MODE_NOTICE =
  "VPN 适配器模式已在 0.3.0 版移除。TorrentPlayer 现在直接连接——请保持你的 VPN 应用处于连接状态，或使用内置 WireGuard 模式并导入服务商的 WireGuard 配置以获得网络熔断保护。";

/** Added while traffic is held (Direct mode) after an update from the VPN adapter mode. */
export const REMOVED_MODE_HELD =
  '在你关闭此提示前，种子流量与搜索保持阻止。';

/** The settings could not be read, and traffic is held (Direct mode). */
export const UNREADABLE_NOTICE =
  'Your network settings could not be read, so TorrentPlayer is not connecting. Check Settings → Network & VPN: choose your VPN or proxy again, or connect directly.';

/** The settings could not be read, and another mode has been chosen since. */
export const UNREADABLE_CHOSEN =
  'Your network settings could not be read when TorrentPlayer started. Check that the connection in Settings → Network & VPN is the one you want.';

/** Added while traffic is held (Direct mode) after the settings could not be read. */
export const UNREADABLE_HELD =
  '在你选择「直接连接」，或在网络设置中挑选 VPN 或代理之前，种子流量与搜索保持阻止。';

/** The status bar button that opens the notice. */
export const HOLD_BUTTON: Record<NetworkHold, string> = {
  vpnAdapterModeRemoved: 'VPN 适配器模式已移除',
  settingsUnreadable: '网络设置无法读取',
};

/** The notice's text, and the line added while traffic is held (null when it is not). */
export function holdNotice(
  reason: NetworkHold,
  held: boolean,
): { text: string; held: string | null } {
  if (reason === 'vpnAdapterModeRemoved') {
    return { text: REMOVED_MODE_NOTICE, held: held ? REMOVED_MODE_HELD : null };
  }
  return held
    ? { text: UNREADABLE_NOTICE, held: UNREADABLE_HELD }
    : { text: UNREADABLE_CHOSEN, held: null };
}

/** Whether the notice is shown. */
export function showHoldNotice(network: Pick<NetworkSettings, 'hold'>): boolean {
  return network.hold !== null;
}

/** Whether the backend holds traffic because of it: the notice is pending in Direct mode. */
export function holdApplies(network: Pick<NetworkSettings, 'mode' | 'hold'>): boolean {
  return network.hold !== null && network.mode === 'direct';
}

/** Hides the notice for good (and, in Direct mode, lets traffic flow). Rejects if not saved. */
export function dismissHoldNotice(): Promise<void> {
  return updateSettings({ network: { hold: null } }).then(() => undefined);
}
