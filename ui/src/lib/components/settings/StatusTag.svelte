<!-- SPDX-License-Identifier: MIT OR Apache-2.0 -->
<script lang="ts">
  /* Says honestly when a setting takes effect. Nothing is shown for settings that apply now. */
  import { availability } from '../../settings';

  interface Props {
    path: string;
  }

  let { path }: Props = $props();

  const status = $derived(availability(path));
</script>

{#if status === 'restart'}
  <span class="tag restart" title="已保存；TorrentPlayer 将在下次启动时应用">
    下次启动时生效
  </span>
{:else if status === 'later'}
  <span class="tag later" title="已保存；该功能上线后生效">
    将在后续版本提供
  </span>
{/if}

<style>
  .tag {
    display: inline-block;
    padding: 0.1rem 0.5rem;
    border-radius: 999px;
    font-size: 0.68rem;
    letter-spacing: 0.02em;
    white-space: nowrap;
    vertical-align: middle;
  }

  .restart {
    background: rgb(242 180 90 / 12%);
    color: var(--accent);
  }

  .later {
    background: rgb(255 255 255 / 6%);
    color: var(--text-muted);
  }
</style>
