<!-- SPDX-License-Identifier: MIT OR Apache-2.0 -->
<script lang="ts">
  import type { Settings } from '../../ipc';
  import Field from './Field.svelte';
  import Toggle from './Toggle.svelte';

  interface Props {
    settings: Settings;
    errors: Record<string, string>;
    update: (path: string, value: unknown) => void;
  }

  let { settings, errors, update }: Props = $props();

  const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3];
  const p = $derived(settings.playback);
  const speeds = $derived(
    SPEEDS.includes(p.defaultSpeed) ? SPEEDS : [...SPEEDS, p.defaultSpeed].sort((a, b) => a - b),
  );
</script>

<section class="card" aria-labelledby="playback-title">
  <h3 id="playback-title">播放</h3>
  <Field
    id="playback-speed"
    label="默认速度"
    path="playback.defaultSpeed"
    help="新视频与音轨开始播放时的速度。"
    error={errors['playback.defaultSpeed']}
  >
    <select
      id="playback-speed"
      value={p.defaultSpeed}
      onchange={(e: Event) => {
        update('playback.defaultSpeed', Number((e.currentTarget as HTMLSelectElement).value));
      }}
    >
      {#each speeds as speed (speed)}
        <option value={speed}>{speed}×</option>
      {/each}
    </select>
  </Field>
  <Field
    id="playback-resume"
    label="从我上次停下的位置继续"
    path="playback.resumePosition"
    help="重新打开视频或音轨时，会从上次的位置继续。"
  >
    <Toggle
      id="playback-resume"
      checked={p.resumePosition}
      describedby="playback-resume-help"
      onchange={(v) => {
        update('playback.resumePosition', v);
      }}
    />
  </Field>
  <Field
    id="playback-subtitles"
    label="自动显示字幕"
    path="playback.subtitlesByDefault"
    help="当视频带有字幕时，自动开启你系统语言的字幕。观看时按 C 可开关字幕。"
  >
    <Toggle
      id="playback-subtitles"
      checked={p.subtitlesByDefault}
      describedby="playback-subtitles-help"
      onchange={(v) => {
        update('playback.subtitlesByDefault', v);
      }}
    />
  </Field>
  <Field
    id="playback-thumbnails"
    label="进度条预览"
    path="playback.seekThumbnails"
    help="在进度条上指向已下载部分时显示该处的视频画面。需要 FFmpeg（高级）。"
  >
    <Toggle
      id="playback-thumbnails"
      checked={p.seekThumbnails}
      describedby="playback-thumbnails-help"
      onchange={(v) => {
        update('playback.seekThumbnails', v);
      }}
    />
  </Field>
  <!-- Hardware decoding (playback.hardwareDecoding) is hidden: no player applies it yet. -->
</section>
