<!-- SPDX-License-Identifier: MIT OR Apache-2.0 -->
<script lang="ts">
  import { onMount } from 'svelte';
  import {
    chooseFfmpegDir,
    errorMessage,
    mediaTools,
    type MediaToolsDto,
    type Settings,
    type SettingsView,
  } from '../../ipc';
  import Field from './Field.svelte';
  import Toggle from './Toggle.svelte';

  interface Props {
    settings: Settings;
    view: SettingsView;
    errors: Record<string, string>;
    update: (path: string, value: unknown) => void;
    /** Shows settings saved by the folder picker. */
    onView: (view: SettingsView) => void;
  }

  let { settings, view, errors, update, onView }: Props = $props();

  /** Longer than the settings page takes to save a change, so a new folder is searched. */
  const RECHECK_AFTER_MS = 600;

  const a = $derived(settings.advanced);
  let tools = $state<MediaToolsDto | null>(null);
  let toolsError = $state<string | null>(null);
  let checking = $state(false);
  let picking = $state(false);
  let checkRequest = 0;

  /** Looks for ffprobe and ffmpeg again, with the saved folder setting. */
  async function check(): Promise<void> {
    const request = ++checkRequest;
    checking = true;
    toolsError = null;
    try {
      const found = await mediaTools();
      if (request === checkRequest) {
        tools = found;
      }
    } catch (reason: unknown) {
      if (request === checkRequest) {
        toolsError = errorMessage(reason);
      }
    } finally {
      if (request === checkRequest) {
        checking = false;
      }
    }
  }

  function usePath(): void {
    update('advanced.ffmpegDir', null);
    setTimeout(() => void check(), RECHECK_AFTER_MS);
  }

  async function pickFolder(): Promise<void> {
    picking = true;
    toolsError = null;
    try {
      // The picker checks and saves the folder: the only way to choose one, since FFmpeg from it
      // runs. The field is read-only.
      const saved = await chooseFfmpegDir();
      if (saved !== null) {
        onView(saved);
        void check();
      }
    } catch (reason: unknown) {
      toolsError = errorMessage(reason);
    } finally {
      picking = false;
    }
  }

  const toolsSummary = $derived.by(() => {
    if (toolsError !== null) {
      return toolsError;
    }
    if (tools === null) {
      return '正在查找 FFmpeg…';
    }
    const where = a.ffmpegDir === null ? 'PATH' : '此文件夹';
    if (tools.ffprobe === null && tools.ffmpeg === null) {
      return `未在 ${where} 找到 FFmpeg。`;
    }
    const found = [tools.ffprobe && 'ffprobe', tools.ffmpeg && 'ffmpeg'].filter(Boolean);
    const missing = [!tools.ffprobe && 'ffprobe', !tools.ffmpeg && 'ffmpeg'].filter(Boolean);
    const version = (tools.ffmpeg ?? tools.ffprobe)?.version;
    return (
      `已找到 ${found.join(' 和 ')}${version ? ` (${version})` : ''}` +
      (missing.length > 0 ? `；未在 ${where} 找到 ${missing.join(' 和 ')}。` : '.')
    );
  });

  onMount(() => {
    void check();
  });
</script>

<section class="card" aria-labelledby="advanced-title">
  <h3 id="advanced-title">高级</h3>
  <Field
    id="advanced-engine"
    label="种子引擎"
    path="advanced.engine"
    help={view.engineOverride === null
      ? "「自动」对所有来源使用 TorrentPlayer 的流式引擎；librqbit 仅解析磁力元数据。"
      : `环境变量 TORRENTPLAYER_ENGINE（${view.engineOverride}）会覆盖此设置。`}
  >
    <select
      id="advanced-engine"
      value={a.engine}
      aria-describedby="advanced-engine-help"
      onchange={(e: Event) => {
        update('advanced.engine', (e.currentTarget as HTMLSelectElement).value);
      }}
    >
      <option value="auto">自动</option>
      <option value="swarm">TorrentPlayer 引擎（torrentplayer-swarm）</option>
      <option value="rqbit">librqbit</option>
    </select>
  </Field>
  <Field
    id="advanced-debug"
    label="调试浮层按键"
    path="advanced.debugOverlay"
    help="播放时按 D 显示流媒体统计。"
  >
    <Toggle
      id="advanced-debug"
      checked={a.debugOverlay}
      describedby="advanced-debug-help"
      onchange={(v) => {
        update('advanced.debugOverlay', v);
      }}
    />
  </Field>
  <Field
    id="advanced-log"
    label="日志详细度"
    path="advanced.logLevel"
    help={view.logLevelOverride
      ? 'The RUST_LOG environment variable overrides this setting.'
      : '立即生效。日志中绝不包含密码或密钥。'}
  >
    <select
      id="advanced-log"
      value={a.logLevel}
      disabled={view.logLevelOverride}
      aria-describedby="advanced-log-help"
      onchange={(e: Event) => {
        update('advanced.logLevel', (e.currentTarget as HTMLSelectElement).value);
      }}
    >
      <option value="error">仅错误</option>
      <option value="warn">警告</option>
      <option value="info">普通</option>
      <option value="debug">详细</option>
      <option value="trace">全部</option>
    </select>
  </Field>
  <Field
    id="advanced-ffmpeg"
    label="FFmpeg 文件夹"
    path="advanced.ffmpegDir"
    help="可选。安装 FFmpeg 后，TorrentPlayer 可获取头部不含时长的视频的长度（使其能正常缓冲），并在进度条上显示预览。它只读取已下载的部分。留空：在 PATH 中查找。"
    error={errors['advanced.ffmpegDir']}
  >
    <div class="folder">
      <input
        id="advanced-ffmpeg"
        class="wide"
        type="text"
        spellcheck="false"
        autocomplete="off"
        placeholder="在 PATH 中"
        readonly
        value={a.ffmpegDir ?? ''}
        aria-describedby="advanced-ffmpeg-help advanced-ffmpeg-status"
        aria-invalid={errors['advanced.ffmpegDir'] !== undefined}
      />
      <p class="status" id="advanced-ffmpeg-status" aria-live="polite">{toolsSummary}</p>
      <div class="folder-actions">
        <button type="button" disabled={picking} onclick={() => void pickFolder()}>
          {picking ? 'Choosing…' : 'Choose folder…'}
        </button>
        {#if a.ffmpegDir !== null}
          <button
            type="button"
            onclick={() => {
              usePath();
            }}>使用 PATH</button
          >
        {/if}
        <button type="button" disabled={checking} onclick={() => void check()}>
          {checking ? 'Checking…' : '重新检查'}
        </button>
      </div>
    </div>
  </Field>
</section>

<style>
  .folder {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 0.4rem;
  }

  .folder-actions {
    display: flex;
    gap: 0.4rem;
  }

  .status {
    margin: 0;
    color: var(--text-muted);
    font-size: 0.85rem;
    text-align: right;
  }
</style>
