<!-- SPDX-License-Identifier: MIT OR Apache-2.0 -->
<script lang="ts">
  /*
   * Connection mode (direct, SOCKS5, built-in WireGuard), the live connection state from the
   * network layer, the connection check, and WireGuard import. Saving a setting applies it: the
   * backend follows every change, so there is no Apply button. While traffic is held (after an
   * update from the removed VPN adapter mode, or because the settings could not be read), a
   * notice shows until it is dismissed (see `src/lib/networkHold.ts`).
   */
  import { onMount } from 'svelte';
  import type { NetworkMode } from '../../bindings/NetworkMode';
  import type { WireGuardSettings } from '../../bindings/WireGuardSettings';
  import {
    checkConnection,
    clearSecret,
    errorMessage,
    importWireGuardConfig,
    recheckNetwork,
    validateWireGuardConfig,
    type NetworkStatus,
    type PublicIp,
    type SecretStatus,
    type Settings,
    type SettingsView,
    type WireGuardSummary,
  } from '../../ipc';
  import {
    INCOMING_HELP,
    MODE_NAMES,
    describeIncoming,
    describeNetwork,
    followNetwork,
  } from '../../network';
  import { holdApplies, showHoldNotice } from '../../networkHold';
  import { followVpnHint, showVpnHint } from '../../vpnHint';
  import NetworkHoldNotice from '../NetworkHoldNotice.svelte';
  import VpnHint from '../VpnHint.svelte';
  import Field from './Field.svelte';
  import SecretField from './SecretField.svelte';
  import Toggle from './Toggle.svelte';

  interface Props {
    settings: Settings;
    errors: Record<string, string>;
    update: (path: string, value: unknown) => void;
    secrets: SecretStatus | null;
    onSecrets: (status: SecretStatus) => void;
    onView: (view: SettingsView) => void;
  }

  let { settings, errors, update, secrets, onSecrets, onView }: Props = $props();

  const MODES: { value: NetworkMode; label: string; help: string }[] = [
    {
      value: 'direct',
      label: '直连',
      help: '直接连接节点。它们能看到你的 IP 地址，除非本机上已连接 VPN 应用。',
    },
    {
      value: 'socks5',
      label: 'SOCKS5 代理',
      help: '将流量经由 SOCKS5 代理路由（许多 VPN 服务商提供）。若代理停止响应，流量将被阻止。',
    },
    {
      value: 'wireGuard',
      label: 'WireGuard',
      help: '导入 VPN 服务商提供的 WireGuard .conf 文件，即可在 TorrentPlayer 内连接。无需单独的 VPN 应用或管理员权限。',
    },
  ];

  const EMPTY_WIREGUARD: WireGuardSettings = {
    name: null,
    addresses: [],
    dns: [],
    peerPublicKey: null,
    peerEndpoint: null,
    allowedIps: [],
    persistentKeepalive: null,
    mtu: null,
  };

  /** Events listed under the status. */
  const SHOWN_EVENTS = 6;

  const n = $derived(settings.network);
  const wg = $derived(n.wireguard);
  const wgConfigured = $derived(wg.peerEndpoint !== null && wg.peerPublicKey !== null);
  const storeAvailable = $derived(secrets?.storeAvailable ?? true);

  let status = $state<NetworkStatus | null>(null);
  let rechecking = $state(false);
  let checking = $state(false);
  let check = $state<PublicIp | null>(null);
  let checkMessage = $state<string | null>(null);
  // Dismissed elsewhere (the status bar) since this page loaded its settings.
  let hintDismissedElsewhere = $state(false);
  let removedDismissedElsewhere = $state(false);
  const removedNotice = $derived(showHoldNotice(n) && !removedDismissedElsewhere);

  // WireGuard import: check first (a summary without keys), then save.
  let importText = $state('');
  let pending = $state<{ text: string; name: string | null; summary: WireGuardSummary } | null>(
    null,
  );
  let importing = $state(false);
  let importMessage = $state<string | null>(null);
  let fileInput: HTMLInputElement | undefined = $state();

  const summary = $derived(status === null ? null : describeNetwork(status, Date.now()));
  const events = $derived(status === null ? [] : status.events.slice(-SHOWN_EVENTS).reverse());
  const canRetry = $derived(
    status !== null && status.mode !== 'direct' && status.state.kind !== 'connected',
  );

  onMount(() => {
    const stopHint = followVpnHint((network) => {
      hintDismissedElsewhere = network.vpnHintDismissed;
      removedDismissedElsewhere = network.hold === null;
    });
    const stopNetwork = followNetwork((next) => {
      status = next;
    });
    return () => {
      stopHint();
      stopNetwork();
    };
  });

  function time(ms: number): string {
    return new Date(ms).toLocaleTimeString(undefined, {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  }

  async function retry(): Promise<void> {
    rechecking = true;
    try {
      status = await recheckNetwork();
    } catch (reason: unknown) {
      checkMessage = errorMessage(reason);
    } finally {
      rechecking = false;
    }
  }

  async function runCheck(): Promise<void> {
    checking = true;
    check = null;
    checkMessage = null;
    try {
      check = await checkConnection();
    } catch (reason: unknown) {
      checkMessage = errorMessage(reason);
    } finally {
      checking = false;
    }
  }

  /** Checks a configuration and shows what it contains; nothing is saved yet. */
  async function preview(text: string, name: string | null): Promise<void> {
    if (text.trim().length === 0 || importing) {
      return;
    }
    importing = true;
    importMessage = null;
    pending = null;
    try {
      pending = { text, name, summary: await validateWireGuardConfig(text) };
    } catch (reason: unknown) {
      importMessage = errorMessage(reason);
    } finally {
      importing = false;
    }
  }

  async function save(): Promise<void> {
    if (pending === null || importing) {
      return;
    }
    importing = true;
    importMessage = null;
    try {
      const result = await importWireGuardConfig(pending.text, pending.name);
      onView(result.view);
      onSecrets(result.secrets);
      importText = '';
      pending = null;
      importMessage = 'Configuration saved. Connecting to the WireGuard server…';
    } catch (reason: unknown) {
      importMessage = errorMessage(reason);
    } finally {
      importing = false;
    }
  }

  function cancelImport(): void {
    pending = null;
    importText = '';
    importMessage = null;
  }

  async function importFile(file: File): Promise<void> {
    if (fileInput) {
      fileInput.value = '';
    }
    if (file.size > 64 * 1024) {
      importMessage = '该文件过大，不像 WireGuard 配置。';
      return;
    }
    // The file's text (with its private key) is never put on screen.
    importText = '';
    await preview(await file.text(), file.name);
  }

  async function removeWireGuard(): Promise<void> {
    update('network.wireguard', EMPTY_WIREGUARD);
    try {
      await clearSecret('wireGuardPresharedKey');
      onSecrets(await clearSecret('wireGuardPrivateKey'));
      importMessage = '配置已移除。';
    } catch (reason: unknown) {
      importMessage = errorMessage(reason);
    }
  }
</script>

<section class="card" aria-labelledby="network-title">
  <h3 id="network-title">网络与 VPN</h3>

  {#if removedNotice && n.hold}
    <div class="vpn-hint">
      <NetworkHoldNotice
        reason={n.hold}
        held={holdApplies(n)}
        onDismiss={() => {
          update('network.hold', null);
        }}
      />
    </div>
  {/if}

  {#if status && summary}
    <div class="status {summary.tone}" role="status" aria-live="polite">
      <div class="status-line">
        <span class="dot" aria-hidden="true"></span>
        <strong class="status-label">{summary.label}</strong>
        {#if canRetry}
          <button type="button" disabled={rechecking} onclick={() => void retry()}>
            {rechecking ? 'Checking…' : '重试'}
          </button>
        {/if}
      </div>
      <dl class="facts">
        <dt>模式</dt>
        <dd>{MODE_NAMES[status.mode]}</dd>
        {#if status.endpoint}
          <dt>端点</dt>
          <dd>{status.endpoint}</dd>
        {/if}
        <dt>种子流量</dt>
        <dd>
          {status.trafficAllowed
            ? '已允许'
            : status.mode === 'direct'
              ? '在上方提示关闭前保持阻止'
              : '被网络熔断阻止'}{status.trafficAllowed && !status.trackersAllowed
            ? ' · trackers off'
            : ''}{status.trafficAllowed && !status.udpAllowed
            ? ' · DHT and UDP off in this mode'
            : ''}{status.trafficAllowed && status.udpAllowed && status.mode === 'wireGuard'
            ? ' · DHT and UDP trackers through WireGuard'
            : status.trafficAllowed && status.udpAllowed && status.mode === 'socks5'
              ? ' · UDP relay when supported by the proxy'
              : ''}
        </dd>
        <dt>入站节点</dt>
        <dd>{describeIncoming(status.incoming)}</dd>
        {#if status.lastCheckMs !== null}
          <dt>上次检查</dt>
          <dd>{time(status.lastCheckMs)}</dd>
        {/if}
      </dl>
      {#if events.length > 0}
        <details class="events">
          <summary>最近事件</summary>
          <ul>
            {#each events as event, i (i)}
              <li class={event.level}>
                <span class="when">{time(event.atMs)}</span>
                {event.message}
              </li>
            {/each}
          </ul>
        </details>
      {/if}
    </div>
  {/if}

  <fieldset class="modes">
    <legend>连接</legend>
    {#each MODES as mode (mode.value)}
      <label class="mode" class:selected={n.mode === mode.value}>
        <input
          type="radio"
          name="network-mode"
          value={mode.value}
          checked={n.mode === mode.value}
          onchange={() => {
            update('network.mode', mode.value);
          }}
        />
        <span class="mode-text">
          <span class="mode-label">
            {mode.label}
          </span>
          <span class="mode-help">{mode.help}</span>
        </span>
      </label>
    {/each}
  </fieldset>

  {#if showVpnHint(n.mode, n.vpnHintDismissed || hintDismissedElsewhere, removedNotice)}
    <div class="vpn-hint">
      <VpnHint
        onDismiss={() => {
          update('network.vpnHintDismissed', true);
        }}
      />
    </div>
  {/if}

  {#if n.mode === 'socks5'}
    <Field
      id="network-host"
      label="代理主机"
      help="Host name or IP address, without socks5:// or a port."
      error={errors['network.socks5.host']}
    >
      <input
        id="network-host"
        class="wide"
        type="text"
        spellcheck="false"
        autocomplete="off"
        placeholder="10.64.0.1"
        value={n.socks5.host}
        aria-describedby="network-host-help"
        aria-invalid={errors['network.socks5.host'] !== undefined}
        oninput={(e: Event) => {
          update('network.socks5.host', (e.currentTarget as HTMLInputElement).value.trim());
        }}
      />
    </Field>
    <Field id="network-port" label="端口" error={errors['network.socks5.port']}>
      <input
        id="network-port"
        class="number"
        type="number"
        min="1"
        max="65535"
        step="1"
        value={n.socks5.port}
        aria-invalid={errors['network.socks5.port'] !== undefined}
        oninput={(e: Event) => {
          update('network.socks5.port', (e.currentTarget as HTMLInputElement).valueAsNumber);
        }}
      />
    </Field>
    <Field
      id="network-user"
      label="用户名"
      help="若代理无需用户名请留空。"
      error={errors['network.socks5.username']}
    >
      <input
        id="network-user"
        type="text"
        spellcheck="false"
        autocomplete="off"
        value={n.socks5.username ?? ''}
        aria-describedby="network-user-help"
        aria-invalid={errors['network.socks5.username'] !== undefined}
        onchange={(e: Event) => {
          const value = (e.currentTarget as HTMLInputElement).value;
          update('network.socks5.username', value === '' ? null : value);
        }}
      />
    </Field>
    <Field
      id="network-password"
      label="密码"
      help={storeAvailable
        ? '存入系统凭据库，绝不写入设置文件。若只有用户名而无密码，流量将被阻止。'
        : '没有可用的系统凭据库，因此无法保存密码。在 Linux 上请安装并解锁 GNOME Keyring 或 KWallet。'}
    >
      <SecretField
        id="network-password"
        secret="socks5Password"
        isSet={secrets?.socks5Password ?? false}
        available={storeAvailable}
        onStatus={onSecrets}
      />
    </Field>
    <Field
      id="network-proxy-dns"
      label="通过代理解析域名"
      path="network.socks5.proxyDns"
      help="开启：由代理解析主机名，你的 DNS 服务器不会看到这些查询。关闭：TorrentPlayer 自行解析，只发送地址。"
    >
      <Toggle
        id="network-proxy-dns"
        checked={n.socks5.proxyDns}
        describedby="network-proxy-dns-help"
        onchange={(v) => {
          update('network.socks5.proxyDns', v);
        }}
      />
    </Field>
    <Field
      id="network-proxy-trackers"
      label="通过代理发送跟踪服务器请求"
      path="network.socks5.proxyTrackers"
      help="关闭：此模式下完全不联系跟踪服务器（绝不直连），因此找到的节点更少。"
    >
      <Toggle
        id="network-proxy-trackers"
        checked={n.socks5.proxyTrackers}
        describedby="network-proxy-trackers-help"
        onchange={(v) => {
          update('network.socks5.proxyTrackers', v);
        }}
      />
    </Field>
    <Field
      id="network-proxy-dht"
      label="通过代理使用 DHT"
      path="network.socks5.proxyDht"
      help="通过 SOCKS5 UDP ASSOCIATE 查找节点。需要支持 UDP 的代理；绝不回退为直连。"
    >
      <Toggle
        id="network-proxy-dht"
        checked={n.socks5.proxyDht}
        describedby="network-proxy-dht-help"
        onchange={(v) => {
          update('network.socks5.proxyDht', v);
        }}
      />
    </Field>
  {/if}

  <Field
    id="network-kill"
    label="网络熔断"
    help="Always on in the SOCKS5 and WireGuard modes: if the proxy or tunnel stops working, torrent traffic is blocked and searches are refused, never falling back to a direct connection. Traffic resumes by itself. In Direct mode, keep your VPN app's own kill switch on."
  >
    <output id="network-kill" class="fixed" aria-describedby="network-kill-help">
      {n.mode === 'direct' ? '直连模式下不需要' : '始终开启'}
    </output>
  </Field>
  <!-- Protocol encryption (network.encryption) is hidden: neither engine applies it yet. -->
  <Field
    id="network-ipv6"
    label="IPv6"
    path="network.ipv6"
    help="在 SOCKS5 与 WireGuard 模式下：禁用会拒绝 IPv6 目标，因此 IPv6 不会绕过隧道外发。"
  >
    <select
      id="network-ipv6"
      value={n.ipv6}
      aria-describedby="network-ipv6-help"
      onchange={(e: Event) => {
        update('network.ipv6', (e.currentTarget as HTMLSelectElement).value);
      }}
    >
      <option value="disable">禁用（仅 IPv4）</option>
      <option value="tunnel">通过隧道路由</option>
    </select>
  </Field>
  <Field
    id="network-incoming"
    label="接受入站节点连接"
    path="network.incomingPeers.enabled"
    help={`可获得更多节点与更好的上传。关闭时：TorrentPlayer 只主动向外连接，因此不会出现防火墙提示。${INCOMING_HELP[n.mode]}`}
  >
    <Toggle
      id="network-incoming"
      checked={n.incomingPeers.enabled}
      describedby="network-incoming-help"
      onchange={(v) => {
        update('network.incomingPeers.enabled', v);
      }}
    />
  </Field>
  {#if n.incomingPeers.enabled}
    <Field
      id="network-incoming-port"
      label="监听端口"
      path="network.incomingPeers.port"
      help="TCP port, 1024–65535. 0 picks a random port each time TorrentPlayer starts; choose a fixed one to forward it on your router or VPN."
      error={errors['network.incomingPeers.port']}
    >
      <input
        id="network-incoming-port"
        class="number"
        type="number"
        min="0"
        max="65535"
        step="1"
        value={n.incomingPeers.port}
        aria-describedby="network-incoming-port-help"
        aria-invalid={errors['network.incomingPeers.port'] !== undefined}
        onchange={(e: Event) => {
          update('network.incomingPeers.port', (e.currentTarget as HTMLInputElement).valueAsNumber);
        }}
      />
    </Field>
    {#if n.mode === 'direct'}
      <Field
        id="network-incoming-upnp"
        label="使用 UPnP 转发端口"
        path="network.incomingPeers.upnp"
        help="在 TorrentPlayer 监听期间请求路由器转发端口（UPnP；不支持 NAT-PMP）。仅直连模式使用：VPN 或代理模式下绝不使用。"
      >
        <Toggle
          id="network-incoming-upnp"
          checked={n.incomingPeers.upnp}
          describedby="network-incoming-upnp-help"
          onchange={(v) => {
            update('network.incomingPeers.upnp', v);
          }}
        />
      </Field>
    {/if}
    {#if status}
      <p class="note" role="status">{describeIncoming(status.incoming)}</p>
    {/if}
  {/if}
  <Field
    id="network-show-ip"
    label="在状态栏显示公网 IP"
    path="network.showPublicIp"
    help="在连接变化时以及每 10 分钟，通过当前模式向 icanhazip.com 查询你的公网 IPv4 与 IPv6 地址。流量被阻止时绝不查询。"
  >
    <Toggle
      id="network-show-ip"
      checked={n.showPublicIp}
      describedby="network-show-ip-help"
      onchange={(v) => {
        update('network.showPublicIp', v);
      }}
    />
  </Field>
  <Field
    id="network-check"
    label="检查连接"
    help="立即通过当前模式询问 icanhazip.com 它看到的 IPv4 与 IPv6 地址。"
  >
    <button id="network-check" type="button" disabled={checking} onclick={() => void runCheck()}>
      {checking ? 'Checking…' : '检查'}
    </button>
  </Field>
  {#if check || checkMessage}
    <p class="note" role="status">
      {#if check}
        Public IPv4: <strong>{check.ipv4 ?? 'none'}</strong>, IPv6:
        <strong>{check.ipv6 ?? 'none'}</strong>, through {MODE_NAMES[check.mode]}{check.mode ===
        'direct'
          ? ' — these are your own addresses, visible to peers'
          : ''}. Checked with {check.service} at {time(check.checkedAtMs)}.
      {:else}
        {checkMessage}
      {/if}
    </p>
  {/if}
</section>

{#if n.mode === 'wireGuard'}
  <section class="card" aria-labelledby="wireguard-title">
    <h3 id="wireguard-title">WireGuard 配置</h3>
    <p class="intro">
      导入 VPN 服务商提供的 <code>.conf</code> 文件，TorrentPlayer 会通过自己的 WireGuard 隧道连接，承载搜索、跟踪服务器与节点连接。你的密钥保存在系统凭据库中。服务器通过认证之前，流量保持阻止。配置中必须包含用于搜索及其他主机名解析的 <code>DNS</code> 服务器。
    </p>
    {#if wgConfigured}
      <dl class="summary">
        {#if wg.name}<dt>名称</dt>
          <dd>{wg.name}</dd>{/if}
        <dt>端点</dt>
        <dd>{wg.peerEndpoint}</dd>
        <dt>地址</dt>
        <dd>{wg.addresses.join(', ') || '—'}</dd>
        <dt>已路由</dt>
        <dd>{wg.allowedIps.join(', ') || '—'}</dd>
        <dt>服务器密钥</dt>
        <dd class="key">{wg.peerPublicKey}</dd>
        <dt>私钥</dt>
        <dd>{secrets?.wireGuardPrivateKey ? '••••••• stored' : '未存储'}</dd>
      </dl>
      <button
        type="button"
        disabled={rechecking || !secrets?.wireGuardPrivateKey}
        onclick={() => void retry()}
      >
        {rechecking
          ? 'Connecting…'
          : status?.state.kind === 'connected'
            ? '检查隧道'
            : '连接'}
      </button>
      <button type="button" class="danger-quiet" onclick={() => void removeWireGuard()}>
        移除配置
      </button>
    {/if}

    {#if pending}
      {@const s = pending.summary}
      <div class="preview" role="status">
        <h4>{pending.name ?? '已粘贴的配置'}: valid</h4>
        <dl class="summary">
          <dt>地址</dt>
          <dd>{s.addresses.join(', ') || '—'}</dd>
          {#if s.dns.length > 0}
            <dt>DNS</dt>
            <dd>{s.dns.join(', ')}</dd>
          {/if}
          {#each s.peers as peer (peer.publicKey)}
            <dt>服务器</dt>
            <dd>
              {peer.endpoint}{peer.hasPresharedKey ? ' · with a preshared key' : ''}
            </dd>
            <dt>已路由</dt>
            <dd>{peer.allowedIps.join(', ')}</dd>
          {/each}
          <dt>密钥</dt>
          <dd>不显示。保存时会存入系统凭据库。</dd>
        </dl>
        {#if s.dns.length === 0}
          <p class="note">
            No DNS server is configured. Add your provider's DNS address to the configuration to use
            search and tracker host names.
          </p>
        {/if}
        {#if !s.routesAllTraffic}
          <p class="note">此配置不会将所有流量通过隧道路由。</p>
        {/if}
        {#each s.warnings as warning, i (i)}
          <p class="note">{warning}</p>
        {/each}
        <div class="actions">
          <button
            type="button"
            class="primary"
            disabled={importing || !storeAvailable}
            onclick={() => void save()}>{importing ? 'Saving…' : '保存配置'}</button
          >
          <button type="button" disabled={importing} onclick={cancelImport}>取消</button>
        </div>
        {#if !storeAvailable}
          <p class="note">没有可用的系统凭据库，因此无法保存密钥。</p>
        {/if}
      </div>
    {:else}
      <div class="import">
        <label for="wireguard-text">粘贴配置</label>
        <textarea
          id="wireguard-text"
          rows="5"
          spellcheck="false"
          autocomplete="off"
          placeholder="[Interface]&#10;PrivateKey = …&#10;Address = …&#10;&#10;[Peer]&#10;PublicKey = …&#10;Endpoint = …"
          bind:value={importText}></textarea>
        <div class="actions">
          <button
            type="button"
            class="primary"
            disabled={importing || importText.trim().length === 0}
            onclick={() => void preview(importText, null)}
            >{importing ? 'Checking…' : '检查配置'}</button
          >
          <button type="button" disabled={importing} onclick={() => fileInput?.click()}>
            选择 .conf 文件…
          </button>
          <input
            bind:this={fileInput}
            type="file"
            accept=".conf,text/plain"
            hidden
            onchange={(e: Event) => {
              const file = (e.currentTarget as HTMLInputElement).files?.[0];
              if (file) {
                void importFile(file);
              }
            }}
          />
        </div>
      </div>
    {/if}
    {#if importMessage}
      <p class="note" role="status">{importMessage}</p>
    {/if}
  </section>
{/if}

<style>
  .vpn-hint {
    margin: 0 0 1rem;
  }

  .status {
    margin: 0 0 1.25rem;
    padding: 0.85rem 1rem;
    border: 1px solid rgb(255 255 255 / 7%);
    border-radius: 0.6rem;
    background: rgb(0 0 0 / 18%);
    font-size: 0.85rem;
  }

  .status-line {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
  }

  .status-label {
    flex: 1;
    min-width: 0;
    font-weight: 500;
  }

  .dot {
    flex: none;
    width: 0.55rem;
    height: 0.55rem;
    border-radius: 50%;
    background: #6b6862;
  }

  .protected .dot {
    background: #57b26f;
  }

  .pending .dot {
    background: #d9b44a;
  }

  .blocked .dot {
    background: #d9604f;
  }

  .blocked .status-label {
    color: #e8907a;
  }

  .facts {
    display: grid;
    grid-template-columns: max-content 1fr;
    gap: 0.25rem 1rem;
    margin: 0.65rem 0 0;
  }

  .events {
    margin-top: 0.6rem;
  }

  .events summary {
    color: var(--text-muted);
    cursor: pointer;
  }

  .events ul {
    margin: 0.4rem 0 0;
    padding: 0;
    list-style: none;
  }

  .events li {
    padding: 0.15rem 0;
    line-height: 1.4;
  }

  .events li.warn {
    color: #e3c27a;
  }

  .events li.error {
    color: #e8907a;
  }

  .when {
    margin-right: 0.5rem;
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
  }

  .modes {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr));
    gap: 0.6rem;
    margin: 0 0 0.75rem;
    padding: 0;
    border: none;
  }

  legend {
    margin-bottom: 0.6rem;
    padding: 0;
    color: var(--text-muted);
    font-size: 0.8rem;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  .mode {
    display: flex;
    gap: 0.6rem;
    align-items: flex-start;
    padding: 0.75rem 0.9rem;
    border: 1px solid rgb(255 255 255 / 8%);
    border-radius: 0.6rem;
    cursor: pointer;
  }

  .mode.selected {
    border-color: rgb(242 180 90 / 55%);
    background: rgb(242 180 90 / 6%);
  }

  .mode:has(input:focus-visible) {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }

  .mode input {
    margin: 0.2rem 0 0;
    accent-color: var(--accent);
  }

  .mode-text {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
  }

  .mode-help {
    color: var(--text-muted);
    font-size: 0.8rem;
    line-height: 1.4;
  }

  .fixed {
    color: var(--text-muted);
    font-size: 0.85rem;
    white-space: nowrap;
  }

  .intro {
    margin: 0 0 1rem;
    color: var(--text-muted);
    font-size: 0.85rem;
    line-height: 1.45;
  }

  .summary {
    display: grid;
    grid-template-columns: max-content 1fr;
    gap: 0.35rem 1rem;
    margin: 0 0 0.75rem;
    font-size: 0.85rem;
  }

  dt {
    color: var(--text-muted);
  }

  dd {
    margin: 0;
    word-break: break-all;
  }

  .key {
    font-family: ui-monospace, 'Cascadia Mono', Consolas, monospace;
    font-size: 0.8rem;
  }

  .preview {
    margin-top: 0.75rem;
    padding: 0.85rem 1rem;
    border: 1px solid rgb(242 180 90 / 30%);
    border-radius: 0.6rem;
  }

  .import {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    margin-top: 0.75rem;
  }

  textarea {
    box-sizing: border-box;
    width: 100%;
    padding: 0.6rem 0.75rem;
    border: 1px solid rgb(255 255 255 / 10%);
    border-radius: 0.5rem;
    background: rgb(0 0 0 / 25%);
    color: var(--text);
    font-family: ui-monospace, 'Cascadia Mono', Consolas, monospace;
    font-size: 0.8rem;
    resize: vertical;
  }

  textarea:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }
</style>
