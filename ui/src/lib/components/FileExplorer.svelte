<!-- SPDX-License-Identifier: MIT OR Apache-2.0 -->
<script lang="ts">
  /*
   * The file explorer: the torrents in the queue and those opened this session on the left;
   * the chosen torrent's videos (lecture order) in the top half and its other files (by
   * folder) in the bottom half; a preview of the selected file at the side (below, on narrow
   * windows). Previews are safe by construction: pictures as data: URLs, text as text, a
   * video's first frame only when its start is downloaded, and metadata for everything else.
   */
  import { onDestroy, onMount } from 'svelte';
  import type { FileSummary } from '../bindings/FileSummary';
  import type { TorrentSummary } from '../bindings/TorrentSummary';
  import { defaultSelection, previewHint, splitFiles, type ExplorerTorrent } from '../explorer';
  import {
    fileName,
    folderOf,
    formatOf,
    isPlayable,
    mayNotPlay,
    playableInWebview,
  } from '../files';
  import { formatBytes } from '../format';
  import {
    errorMessage,
    fileSaveStatus,
    previewFile,
    preloadStatus,
    stopPreview,
    type FilePreviewDto,
    type FileSaveStatusDto,
    type PreloadStatusDto,
  } from '../ipc';
  import { preloadActive, preloadLabel } from '../search';
  import CopyPath from './CopyPath.svelte';

  interface Props {
    /** Every torrent to explore (see `explorerTorrents`). */
    torrents: readonly ExplorerTorrent[];
    /** The torrent shown. */
    torrent: TorrentSummary;
    busy: boolean;
    /** Only the selected entry's metadata request disables its button. */
    isLoading: (entry: ExplorerTorrent) => boolean;
    starting: number | null;
    error: string | null;
    /** The file of this torrent playing now, if any. */
    playingIndex: number | null;
    isQueued: (file: FileSummary) => boolean;
    onSelectTorrent: (entry: ExplorerTorrent) => void;
    onPlay: (file: FileSummary) => void;
    onQueue: (file: FileSummary) => void;
    onRemove: (file: FileSummary) => void;
    /** Queues every video not queued yet, in lecture order. */
    onQueueAll: (files: FileSummary[]) => void;
  }

  let {
    torrents,
    torrent,
    busy,
    isLoading,
    starting,
    error,
    playingIndex,
    isQueued,
    onSelectTorrent,
    onPlay,
    onQueue,
    onRemove,
    onQueueAll,
  }: Props = $props();

  /** Wait before asking for a preview, so arrowing through files does not fetch each one. */
  const PREVIEW_DELAY_MS = 200;

  const split = $derived(splitFiles(torrent.files));
  const unqueued = $derived(split.videos.filter((f) => !isQueued(f)));
  let selected = $state<number | null>(null);
  const selectedFile = $derived(torrent.files.find((f) => f.index === selected) ?? null);
  let preview = $state.raw<FilePreviewDto | null>(null);
  let previewError = $state<string | null>(null);
  let previewing = $state(false);
  let fileSaves = $state.raw<{
    torrentId: number;
    files: Record<number, FileSaveStatusDto>;
  } | null>(null);
  const saveStatuses = $derived(fileSaves?.torrentId === torrent.id ? fileSaves.files : {});
  const savedFile = $derived(selected === null ? null : (saveStatuses[selected] ?? null));
  let copyingFile = $state<number | null>(null);
  let copiedFile = $state<number | null>(null);
  let copyMessage = $state<string | null>(null);
  let copyTimer: ReturnType<typeof setTimeout> | undefined;

  async function copyFilePath(file: FileSummary): Promise<void> {
    const id = torrent.id;
    copyingFile = file.index;
    copiedFile = null;
    copyMessage = null;
    clearTimeout(copyTimer);
    try {
      const status = await fileSaveStatus(id, file.index);
      if (torrent.id !== id) {
        return;
      }
      fileSaves = { torrentId: id, files: { ...saveStatuses, [file.index]: status } };
      if (status.path === null) {
        copyMessage =
          status.error ??
          (status.saving
            ? '该文件正在保存，稍后即可获取其路径。'
            : '该文件下载完成后即可获取保存路径。');
        return;
      }
      await navigator.clipboard.writeText(status.path);
      if (torrent.id !== id) {
        return;
      }
      copiedFile = file.index;
      copyMessage = '文件路径已复制。';
      copyTimer = setTimeout(() => {
        copiedFile = null;
        copyMessage = null;
      }, 2000);
    } catch (reason: unknown) {
      if (torrent.id === id) {
        copyMessage = `无法复制路径：${errorMessage(reason)}`;
      }
    } finally {
      if (torrent.id === id) {
        copyingFile = null;
      }
    }
  }

  onDestroy(() => {
    clearTimeout(copyTimer);
  });

  // Follow every media row until its complete file is published, including unselected files.
  // Late replies from another torrent never reveal its saved locations here.
  $effect(() => {
    const id = torrent.id;
    let pending = split.videos.map((file) => file.index);
    fileSaves = { torrentId: id, files: {} };
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function follow(): Promise<void> {
      const retry: number[] = [];
      // Limit outstanding requests when a course contains many media files.
      for (let offset = 0; offset < pending.length; offset += 8) {
        const indices = pending.slice(offset, offset + 8);
        const results = await Promise.all(
          indices.map(async (index) => {
            try {
              return { index, status: await fileSaveStatus(id, index) };
            } catch (reason: unknown) {
              return {
                index,
                status: { path: null, saving: false, error: errorMessage(reason) },
              };
            }
          }),
        );
        if (stopped) {
          return;
        }
        const files = { ...saveStatuses };
        for (const { index, status } of results) {
          files[index] = status;
          if (status.path === null) {
            retry.push(index);
          }
        }
        fileSaves = { torrentId: id, files };
      }
      pending = retry;
      if (pending.length > 0) {
        timer = setTimeout(() => void follow(), 1000);
      }
    }
    void follow();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  });
  // What screen readers hear of the preview: a short line, not the text shown (up to 64 KB).
  const previewStatus = $derived.by(() => {
    if (selectedFile === null) {
      return '';
    }
    if (
      preview?.image ||
      (preview?.text !== undefined && preview.text !== null) ||
      preview?.video
    ) {
      return `Preview of ${fileName(selectedFile.path)}`;
    }
    if (previewing && previewHint(selectedFile) !== 'none') {
      return '正在加载预览…';
    }
    return previewError ?? preview?.note ?? '此类文件不支持预览。';
  });

  /** A preview video that goes away stops loading, so it does not keep the stream open. */
  function unloadOnRemove(media: HTMLVideoElement): () => void {
    return () => {
      media.removeAttribute('src');
      media.load();
    };
  }

  // A torrent shown anew keeps a still-present selection, else picks the file playing or the
  // first video.
  let shownTorrent: number | null = null;
  $effect.pre(() => {
    if (torrent.id !== shownTorrent) {
      shownTorrent = torrent.id;
      copyingFile = null;
      copiedFile = null;
      copyMessage = null;
      clearTimeout(copyTimer);
      selected = defaultSelection(splitFiles(torrent.files), null, playingIndex);
    }
  });

  // The preview follows the selection; an answer for an older selection is dropped.
  let previewSeq = 0;
  $effect(() => {
    const id = torrent.id;
    const index = selected;
    const seq = ++previewSeq;
    preview = null;
    previewError = null;
    if (index === null) {
      previewing = false;
      return;
    }
    previewing = true;
    const timer = setTimeout(() => {
      previewFile(id, index)
        .then((p) => {
          if (seq === previewSeq) {
            preview = p;
          }
        })
        .catch((reason: unknown) => {
          if (seq === previewSeq) {
            previewError = errorMessage(reason);
          }
        })
        .finally(() => {
          if (seq === previewSeq) {
            previewing = false;
          }
        });
    }, PREVIEW_DELAY_MS);
    return () => {
      clearTimeout(timer);
    };
  });

  // A search may have preloaded the start of one of these files.
  let preload = $state<PreloadStatusDto | null>(null);
  const preloaded = $derived(preloadLabel(preload, torrent.infoHash));
  onMount(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    async function follow(): Promise<void> {
      try {
        const status = await preloadStatus();
        if (stopped) {
          return;
        }
        preload = status;
        if (preloadActive(status)) {
          timer = setTimeout(() => void follow(), 700);
        }
      } catch {
        preload = null;
      }
    }
    void follow();
    return () => {
      stopped = true;
      clearTimeout(timer);
      // The explorer closed: its preview video must not keep its torrent from clean-up.
      stopPreview().catch(() => undefined);
    };
  });

  function kindLabel(file: FileSummary): string {
    switch (file.kind) {
      case 'video':
        return '视频';
      case 'audio':
        return '音频';
      case 'subtitle':
        return '字幕';
      case 'document':
        return '文档';
      default:
        return previewHint(file) === 'image' ? '图片' : '文件';
    }
  }

  /** Arrow keys move the selection through the rows of one list. */
  function onListKey(event: KeyboardEvent, list: readonly FileSummary[]): void {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') {
      return;
    }
    const at = list.findIndex((f) => f.index === selected);
    const next =
      list[Math.min(Math.max(at + (event.key === 'ArrowDown' ? 1 : -1), 0), list.length - 1)];
    if (next) {
      event.preventDefault();
      selected = next.index;
      const host = event.currentTarget as HTMLElement;
      host.querySelector<HTMLElement>(`[data-file="${String(next.index)}"]`)?.focus();
    }
  }
</script>

{#snippet fileRow(file: FileSummary, video: boolean)}
  <li class:selected={selected === file.index} class:playing={playingIndex === file.index}>
    <button
      type="button"
      class="pick"
      data-file={file.index}
      aria-pressed={selected === file.index}
      ondblclick={() => {
        if (video && starting === null && !busy) {
          onPlay(file);
        }
      }}
      onclick={() => {
        selected = file.index;
      }}
    >
      <span class="name">{fileName(file.path)}</span>
      <span class="meta">
        {#if playingIndex === file.index}<span class="tag">正在播放 ·</span>
        {:else if video && preloaded && preload?.infoHash === torrent.infoHash && preload.fileIndex === file.index}<span
            class="tag">{preloaded} ·</span
          >
        {/if}
        {starting === file.index ? 'Starting…' : formatBytes(file.length)}
        {#if video && !playableInWebview(file.path)}· {mayNotPlay(formatOf(file.path))}{/if}
      </span>
    </button>
    {#if video}
      {@const queued = isQueued(file)}
      <span class="actions">
        {#if saveStatuses[file.index]?.path}
          <button
            type="button"
            class="small"
            disabled={copyingFile !== null}
            aria-label={`复制 ${fileName(file.path)} 的已保存文件路径`}
            title="复制已完成文件的位置"
            onclick={() => void copyFilePath(file)}
            >{copyingFile === file.index
              ? 'Copying…'
              : copiedFile === file.index
                ? '已复制'
                : '复制路径'}</button
          >
        {/if}
        <button
          type="button"
          class="small"
          disabled={starting !== null || busy}
          aria-label={`Play ${fileName(file.path)}`}
          title="立即播放"
          onclick={() => {
            onPlay(file);
          }}>▶</button
        >
        <button
          type="button"
          class="small"
          class:queued
          aria-label={queued
            ? `${playingIndex === file.index ? '停止并移除' : '移除'} ${fileName(file.path)} from the queue`
            : `Queue ${fileName(file.path)}`}
          title={queued
            ? playingIndex === file.index
              ? 'Stop playback and remove from the queue'
              : '从队列移除'
            : '加入队列。它会在后台下载；何时播放由你决定。'}
          onclick={() => {
            if (queued) {
              onRemove(file);
            } else {
              onQueue(file);
            }
          }}
          >{queued ? (playingIndex === file.index ? '停止并移除' : '移除') : '+ 队列'}</button
        >
      </span>
    {/if}
  </li>
{/snippet}

<section class="explorer" aria-labelledby="explorer-heading">
  <nav class="torrents" aria-label="种子">
    <h2 class="sr-only" id="explorer-heading" tabindex="-1">文件</h2>
    <ul>
      {#each torrents as entry (entry.key)}
        <li>
          <button
            type="button"
            class:current={entry.torrent?.id === torrent.id}
            aria-current={entry.torrent?.id === torrent.id ? 'true' : undefined}
            disabled={isLoading(entry) && entry.torrent === null}
            title={entry.name}
            onclick={() => {
              onSelectTorrent(entry);
            }}
          >
            <span class="name">{entry.name}</span>
            <span class="meta">
              {isLoading(entry)
                ? '加载中…'
                : entry.queued > 0
                  ? `${String(entry.queued)} queued`
                  : '已打开'}
              {#if entry.torrent}· {formatBytes(entry.torrent.totalLength)}{/if}
            </span>
          </button>
        </li>
      {/each}
    </ul>
  </nav>

  <div class="main">
    <header>
      <h3 title={torrent.name}>{torrent.name}</h3>
      <p class="meta">
        {formatBytes(torrent.totalLength)} · {split.videos.length} video{split.videos.length === 1
          ? ''
          : 's'} · {split.others.reduce((n, g) => n + g.files.length, 0)} other files
        {#if split.videos.length > 1}
          ·
          <button
            type="button"
            class="link"
            disabled={unqueued.length === 0}
            onclick={() => {
              onQueueAll(unqueued);
            }}
            >{unqueued.length === 0
              ? '全部视频已加入队列'
              : `全部加入队列（${String(unqueued.length)}）`}</button
          >
        {/if}
      </p>
      {#if error}<p class="error" role="alert">{error}</p>{/if}
      {#if copyMessage}<p class="copy-message" role="status">{copyMessage}</p>{/if}
    </header>

    <div class="panes">
      <div class="lists">
        <section class="half" aria-label="视频">
          <h4>视频</h4>
          {#if split.videos.length === 0}
            <p class="empty">该种子中没有视频。</p>
          {:else}
            <!-- svelte-ignore a11y_no_noninteractive_element_interactions (↑/↓ move between the rows' buttons) -->
            <ul
              onkeydown={(event: KeyboardEvent) => {
                onListKey(event, split.videos);
              }}
            >
              {#each split.videos as file (file.index)}
                <!-- eslint-disable-next-line @typescript-eslint/no-confusing-void-expression -- a local snippet is typed as returning void -->
                {@render fileRow(file, true)}
              {/each}
            </ul>
          {/if}
        </section>
        <section class="half" aria-label="其他文件">
          <h4>其他文件</h4>
          {#if split.others.length === 0}
            <p class="empty">没有其他内容。</p>
          {:else}
            {@const others = split.others.flatMap((g) => g.files)}
            <div
              role="presentation"
              onkeydown={(event: KeyboardEvent) => {
                onListKey(event, others);
              }}
            >
              {#each split.others as group (group.folder)}
                {#if group.folder}<p class="folder">{group.folder}</p>{/if}
                <ul>
                  {#each group.files as file (file.index)}
                    <!-- eslint-disable-next-line @typescript-eslint/no-confusing-void-expression -- a local snippet is typed as returning void -->
                    {@render fileRow(file, false)}
                  {/each}
                </ul>
              {/each}
            </div>
          {/if}
        </section>
      </div>

      <aside class="preview" aria-label="预览">
        <p class="sr-only" role="status">{previewStatus}</p>
        {#if selectedFile}
          <div class="view">
            {#if preview?.image}
              <img src={preview.image} alt={fileName(selectedFile.path)} />
            {:else if preview?.text !== undefined && preview.text !== null}
              <pre>{preview.text}</pre>
              {#if preview.truncated}<p class="note">仅显示前 64 KB。</p>{/if}
            {:else if preview?.video}
              <video
                {@attach unloadOnRemove}
                src={preview.video}
                muted
                playsinline
                preload="metadata"
              ></video>
            {:else if previewing && previewHint(selectedFile) !== 'none'}
              <p class="note">正在加载预览…</p>
            {:else}
              <p class="note">
                {previewError ?? preview?.note ?? '此类文件不支持预览。'}
              </p>
            {/if}
          </div>
          <dl>
            <dt>名称</dt>
            <dd>{fileName(selectedFile.path)}</dd>
            {#if folderOf(selectedFile.path)}
              <dt>文件夹</dt>
              <dd>{folderOf(selectedFile.path)}</dd>
            {/if}
            <dt>大小</dt>
            <dd>{formatBytes(selectedFile.length)}</dd>
            <dt>类型</dt>
            <dd>{kindLabel(selectedFile)}</dd>
          </dl>
          {#if isPlayable(selectedFile)}
            <div class="saved-location">
              <label for="saved-file-location">已保存文件</label>
              {#if savedFile?.path}
                <CopyPath id="saved-file-location" path={savedFile.path} label="已保存文件" />
              {:else}
                <p class="note" role="status">
                  {savedFile?.error ??
                    (savedFile?.saving
                      ? 'Saving the completed file…'
                      : '该文件下载完成后会显示位置。')}
                </p>
              {/if}
            </div>
          {/if}
        {:else}
          <p class="note">选择一个文件以预览。</p>
        {/if}
      </aside>
    </div>
  </div>
</section>

<style>
  .saved-location {
    display: grid;
    gap: 0.4rem;
    padding: 0.75rem 0;
    font-size: 0.85rem;
    min-width: 0;
  }

  .copy-message {
    color: var(--text-muted);
    font-size: 0.85rem;
  }

  .explorer {
    display: grid;
    grid-template-columns: minmax(11rem, 15rem) minmax(0, 1fr);
    height: 100%;
    background: linear-gradient(180deg, #17150f 0%, var(--bg) 40%);
  }

  .torrents {
    overflow-y: auto;
    padding: 0.75rem 0.4rem;
    border-right: 1px solid rgb(255 255 255 / 5%);
  }

  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  button {
    border: none;
    background: none;
    color: inherit;
    font: inherit;
    cursor: pointer;
  }

  button:disabled {
    cursor: default;
    opacity: 0.5;
  }

  button:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }

  .torrents button {
    display: grid;
    gap: 0.1rem;
    width: 100%;
    padding: 0.5rem 0.6rem;
    border-radius: 0.5rem;
    text-align: left;
  }

  .torrents button:hover:not(:disabled) {
    background: rgb(255 255 255 / 4%);
  }

  .torrents button.current {
    background: rgb(242 180 90 / 9%);
    color: var(--accent);
  }

  .name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .meta {
    color: var(--text-muted);
    font-size: 0.78rem;
    font-variant-numeric: tabular-nums;
  }

  .main {
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    padding: 1rem clamp(0.75rem, 3vw, 2rem) 0.75rem;
  }

  header h3 {
    margin: 0 0 0.2rem;
    overflow: hidden;
    font-family: var(--font-display);
    font-size: clamp(1.25rem, 2.6vw, 1.8rem);
    font-weight: 400;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  header .meta {
    margin: 0 0 0.75rem;
    font-size: 0.85rem;
  }

  .error {
    color: #e8907a;
  }

  .link {
    padding: 0;
    color: var(--accent);
  }

  .link:hover:not(:disabled) {
    text-decoration: underline;
  }

  .panes {
    display: grid;
    flex: 1;
    grid-template-columns: minmax(0, 1fr) minmax(14rem, 22rem);
    gap: 1rem;
    min-height: 0;
  }

  .lists {
    display: grid;
    grid-template-rows: 1fr 1fr;
    gap: 0.75rem;
    min-height: 0;
  }

  .half {
    min-height: 0;
    overflow-y: auto;
    padding: 0.5rem;
    border: 1px solid #24221e;
    border-radius: 0.6rem;
    background: rgb(21 21 28 / 60%);
  }

  h4 {
    margin: 0 0 0.35rem 0.35rem;
    color: var(--text-muted);
    font-size: 0.72rem;
    font-weight: 600;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  .folder {
    margin: 0.5rem 0.35rem 0.15rem;
    color: var(--text-muted);
    font-size: 0.75rem;
    overflow-wrap: anywhere;
  }

  .empty {
    margin: 0.35rem;
    color: var(--text-muted);
    font-size: 0.85rem;
  }

  .half li {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    border-radius: 0.45rem;
  }

  .half li:hover {
    background: rgb(255 255 255 / 3%);
  }

  .half li.selected {
    background: rgb(255 255 255 / 6%);
  }

  .half li.playing .name {
    color: var(--accent);
  }

  .pick {
    display: grid;
    gap: 0.05rem;
    min-width: 0;
    padding: 0.4rem 0.5rem;
    border-radius: 0.45rem;
    text-align: left;
  }

  .tag {
    color: var(--accent);
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 0.25rem;
    padding-right: 0.35rem;
  }

  .small {
    padding: 0.25rem 0.55rem;
    border: 1px solid #3a3731;
    border-radius: 0.4rem;
    color: var(--text-muted);
    font-size: 0.78rem;
    white-space: nowrap;
  }

  .small:hover:not(:disabled) {
    color: var(--text);
  }

  .small.queued {
    border-color: transparent;
    color: var(--accent);
  }

  .preview {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    min-height: 0;
    min-width: 0;
    overflow-y: auto;
    padding: 0.75rem;
    border: 1px solid #24221e;
    border-radius: 0.6rem;
    background: rgb(21 21 28 / 60%);
  }

  .view {
    display: grid;
    place-items: center;
    min-height: 8rem;
    overflow: hidden;
    border-radius: 0.45rem;
    background: #0d0d12;
  }

  .view img,
  .view video {
    display: block;
    max-width: 100%;
    max-height: 18rem;
  }

  pre {
    width: 100%;
    max-height: 22rem;
    margin: 0;
    padding: 0.6rem;
    box-sizing: border-box;
    overflow: auto;
    color: var(--text);
    font-size: 0.75rem;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  .note {
    margin: 0.5rem;
    color: var(--text-muted);
    font-size: 0.82rem;
    text-align: center;
  }

  dl {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    gap: 0.25rem 0.75rem;
    margin: 0;
    font-size: 0.82rem;
  }

  dt {
    color: var(--text-muted);
  }

  dd {
    margin: 0;
    overflow-wrap: anywhere;
  }

  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }

  /* Narrow windows: torrents in a strip on top, the preview below the lists. */
  @media (max-width: 900px) {
    .explorer {
      grid-template-columns: minmax(0, 1fr);
      grid-template-rows: auto minmax(0, 1fr);
    }

    .torrents {
      padding: 0.4rem;
      border-right: none;
      border-bottom: 1px solid rgb(255 255 255 / 5%);
    }

    .torrents ul {
      display: flex;
      gap: 0.25rem;
      overflow-x: auto;
    }

    .torrents button {
      width: auto;
      max-width: 14rem;
    }

    .panes {
      grid-template-columns: minmax(0, 1fr);
      grid-template-rows: minmax(16rem, 1fr) auto;
      overflow-y: auto;
    }
  }
</style>
