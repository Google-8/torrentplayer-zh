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

  const s = $derived(settings.search);
</script>

<section class="card" aria-labelledby="search-title">
  <h3 id="search-title">搜索</h3>
  <h4>来源</h4>
  <Field
    id="search-emberglow"
    label="Emberglow"
    path="search.sources.emberglow"
    help="search.emberglow.tech, querying all of its indexers."
  >
    <Toggle
      id="search-emberglow"
      checked={s.sources.emberglow}
      describedby="search-emberglow-help"
      onchange={(v) => {
        update('search.sources.emberglow', v);
      }}
    />
  </Field>
  <Field
    id="search-ia"
    label="Internet Archive"
    path="search.sources.internetArchive"
    help="公版电影、音乐、有声书等。"
  >
    <Toggle
      id="search-ia"
      checked={s.sources.internetArchive}
      disabled
      onchange={() => undefined}
    />
  </Field>
  <Field
    id="search-at"
    label="Academic Torrents"
    path="search.sources.academicTorrents"
    help="科研数据集与课程视频。"
  >
    <Toggle
      id="search-at"
      checked={s.sources.academicTorrents}
      disabled
      onchange={() => undefined}
    />
  </Field>

  <h4>结果</h4>
  <Field id="search-adult" label="隐藏成人内容" path="search.hideAdult">
    <Toggle
      id="search-adult"
      checked={s.hideAdult}
      onchange={(v) => {
        update('search.hideAdult', v);
      }}
    />
  </Field>
  <Field
    id="search-open"
    label="仅开放许可"
    path="search.openLicenseOnly"
    help="只显示具有已知开放许可（如 Creative Commons）的结果。"
  >
    <Toggle
      id="search-open"
      checked={s.openLicenseOnly}
      describedby="search-open-help"
      onchange={(v) => {
        update('search.openLicenseOnly', v);
      }}
    />
  </Field>
  <Field
    id="search-preload"
    label="预加载最佳结果"
    path="search.preloadTopResult"
    help="在后台开始加载首位结果的前几分钟内容，使其可立即播放。除非你播放，否则不上传任何内容。"
  >
    <Toggle
      id="search-preload"
      checked={s.preloadTopResult}
      describedby="search-preload-help"
      onchange={(v) => {
        update('search.preloadTopResult', v);
      }}
    />
  </Field>
  <Field
    id="search-count"
    label="每次搜索的结果数"
    path="search.resultsPerSearch"
    error={errors['search.resultsPerSearch']}
  >
    <input
      id="search-count"
      class="number"
      type="number"
      min="10"
      max="500"
      step="10"
      value={s.resultsPerSearch}
      aria-invalid={errors['search.resultsPerSearch'] !== undefined}
      oninput={(e: Event) => {
        update('search.resultsPerSearch', (e.currentTarget as HTMLInputElement).valueAsNumber);
      }}
    />
  </Field>
</section>
