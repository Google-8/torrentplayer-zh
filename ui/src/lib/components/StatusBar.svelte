<!-- SPDX-License-Identifier: MIT OR Apache-2.0 -->
<script lang="ts">
  import { formatEta } from '../downloads';
  import { formatPercent, formatRate } from '../format';
  import type { StatusInfo } from '../stats';

  let {
    downloadBps,
    uploadBps,
    peersLive,
    peersConnecting,
    peersSeen,
    bufferedSecs,
    health,
    stalled,
    fileDownloaded,
    fileLength,
    etaSecs,
  }: StatusInfo = $props();

  const complete = $derived(fileLength > 0 && fileDownloaded >= fileLength);
  const left = $derived(formatEta(etaSecs));
  // While stalled the buffer is not enough to play, whatever it holds.
  const ahead = $derived(
    stalled
      ? '缓冲中'
      : bufferedSecs === null
        ? '—'
        : `${Math.floor(Math.max(0, bufferedSecs)).toString()}s ahead`,
  );
</script>

<div class="status">
  <span title="下载与上传速度"
    >↓ {formatRate(downloadBps)} ↑ {formatRate(uploadBps)}</span
  >
  <span class="sep">·</span>
  <span
    title={`${peersLive.toString()} connected · ${peersConnecting.toString()} connecting · ${peersSeen.toString()} seen`}
  >
    {peersLive} peer{peersLive === 1 ? '' : 's'}
  </span>
  <span class="sep">·</span>
  <span title="播放头之前已缓冲的媒体">
    <span class={`health ${health}`} aria-hidden="true"></span>
    {ahead}
  </span>
  <span class="sep">·</span>
  <span title="此文件已下载的份额">{formatPercent(fileDownloaded, fileLength)}</span>
  {#if !complete && left !== null}
    <span class="sep">·</span>
    <span title="下载此文件剩余部分所需时间">剩余 {left}</span>
  {/if}
</div>

<style>
  .status {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0 0.4rem;
    color: var(--text-muted);
    font-size: 0.75rem;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .sep {
    opacity: 0.5;
  }

  .health {
    display: inline-block;
    width: 0.45rem;
    height: 0.45rem;
    margin-right: 0.15rem;
    border-radius: 50%;
    background: #6b6862;
    vertical-align: 0.05em;
  }

  .health.good {
    background: #57b26f;
  }

  .health.low {
    background: #d9b44a;
  }

  .health.stalled {
    background: #d9604f;
  }
</style>
