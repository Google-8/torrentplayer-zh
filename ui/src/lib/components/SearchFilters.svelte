<!-- SPDX-License-Identifier: MIT OR Apache-2.0 -->
<script lang="ts">
  /*
   * Filters and sorting over the search results on screen: one compact, wrapping row of
   * menus. They apply at once, without searching again, and stay set for the session.
   */
  import type { SearchResultDto } from '../bindings/SearchResultDto';
  import {
    DEFAULT_FILTERS,
    RESOLUTION_STEPS,
    SEEDER_STEPS,
    SIZE_STEPS,
    SORT_LABELS,
    activeFilterCount,
    facets,
    hiddenNonVideos,
    type SearchFilters,
    type SortKey,
  } from '../filters';
  import { formatBytes } from '../format';

  interface Props {
    filters: SearchFilters;
    /** Every result of the search, for the category and source menus. */
    results: readonly SearchResultDto[];
    shown: number;
    /** The best pick exists but the filters hide it. */
    bestPickHidden: boolean;
  }

  // eslint-disable-next-line @typescript-eslint/no-useless-default-assignment -- $bindable() makes the prop bindable; it is not a default value
  let { filters = $bindable(), results, shown, bestPickHidden }: Props = $props();

  const options = $derived(facets(results));
  const active = $derived(activeFilterCount(filters));
  const notVideos = $derived(hiddenNonVideos(results, filters));
  const sorts = Object.keys(SORT_LABELS) as SortKey[];

  /** The menu's choices, keeping a chosen value that this search does not have. */
  function withChosen(
    list: { value: string; count: number }[],
    chosen: string | null,
  ): { value: string; count: number }[] {
    if (chosen === null || list.some((f) => f.value.toLowerCase() === chosen.toLowerCase())) {
      return list;
    }
    return [{ value: chosen, count: 0 }, ...list];
  }

  function reset(): void {
    filters = { ...DEFAULT_FILTERS, sort: filters.sort };
  }

  const resolutionLabel = (r: number): string =>
    r === 0 ? '任意画质' : r === 2160 ? '4K only' : `${String(r)}p and up`;
</script>

<div class="filters" role="group" aria-label="筛选与排序结果">
  <label class="sort" class:set={filters.sort !== 'relevance'}>
    <span>排序</span>
    <select bind:value={filters.sort}>
      {#each sorts as key (key)}
        <option value={key}>{SORT_LABELS[key]}</option>
      {/each}
    </select>
  </label>
  <span class="divider" aria-hidden="true"></span>

  <select
    bind:value={filters.minResolution}
    aria-label="最低画质"
    class:set={filters.minResolution !== 0}
  >
    {#each RESOLUTION_STEPS as r (r)}
      <option value={r}>{resolutionLabel(r)}</option>
    {/each}
  </select>

  <select
    bind:value={filters.minSeeders}
    aria-label="最少做种者"
    class:set={filters.minSeeders !== 0}
  >
    {#each SEEDER_STEPS as n (n)}
      <option value={n}>{n === 0 ? '任意做种者' : `${String(n)}+ seeders`}</option>
    {/each}
  </select>

  <select
    bind:value={filters.minSizeBytes}
    aria-label="最小体积"
    class:set={filters.minSizeBytes !== null}
  >
    <option value={null}>不限最小体积</option>
    {#each SIZE_STEPS as bytes (bytes)}
      <option value={bytes}>≥ {formatBytes(bytes)}</option>
    {/each}
  </select>

  <select
    bind:value={filters.maxSizeBytes}
    aria-label="最大体积"
    class:set={filters.maxSizeBytes !== null}
  >
    <option value={null}>不限最大体积</option>
    {#each SIZE_STEPS as bytes (bytes)}
      <option value={bytes}>≤ {formatBytes(bytes)}</option>
    {/each}
  </select>

  <select bind:value={filters.indexer} aria-label="来源" class:set={filters.indexer !== null}>
    <option value={null}>全部来源</option>
    {#each withChosen(options.indexers, filters.indexer) as facet (facet.value)}
      <option value={facet.value}>{facet.value} ({facet.count})</option>
    {/each}
  </select>

  <label class="check" class:set={filters.playableOnly}>
    <input type="checkbox" bind:checked={filters.playableOnly} />可在此播放</label>
  <label class="check" class:set={filters.hideCamera}>
    <input type="checkbox" bind:checked={filters.hideCamera} />
    排除枪版
  </label>
  <label class="check" title="隐藏电子书、软件和游戏（保留视频与音频）">
    <input type="checkbox" bind:checked={filters.videosOnly} />
    Playable only
  </label>

  <p class="summary" aria-live="polite">
    {#if active > 0}
      {shown} of {results.length} shown
      <button type="button" class="link" onclick={reset}>重置筛选</button>
    {/if}
    {#if notVideos > 0}
      <span class="hidden-pick">{active > 0 ? '· ' : ''}{notVideos} 隐藏：无内容可播放</span>
      <button
        type="button"
        class="link"
        onclick={() => {
          filters = { ...filters, videosOnly: false };
        }}>显示</button
      >
    {/if}
    {#if bestPickHidden}
      <span class="hidden-pick">· 首选结果被筛选条件隐藏</span>
    {/if}
  </p>
</div>

<style>
  .filters {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem 0.4rem;
    width: 100%;
    min-width: 0;
    text-align: left;
  }

  /* "排序" first in the row, so it is the first thing seen and stays at the start when the
     row wraps on narrow windows. */
  .sort {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 0.35rem;
    color: var(--text);
    font-size: 0.8rem;
    font-weight: 500;
  }

  .sort select {
    color: var(--text);
  }

  .sort.set select {
    border-color: #4a3f2c;
    color: var(--accent);
  }

  .divider {
    width: 1px;
    height: 1.1rem;
    margin: 0 0.15rem;
    background: rgb(255 255 255 / 10%);
  }

  select,
  .check {
    max-width: 12rem;
    padding: 0.3rem 0.45rem;
    border: 1px solid #2c2a26;
    border-radius: 0.45rem;
    background: var(--surface);
    color: var(--text-muted);
    font: inherit;
    font-size: 0.8rem;
    cursor: pointer;
  }

  select:hover,
  .check:hover {
    color: var(--text);
  }

  select:focus-visible,
  .check:focus-within {
    outline: 2px solid rgb(242 180 90 / 50%);
    outline-offset: 1px;
  }

  .set {
    border-color: #4a3f2c;
    color: var(--accent);
  }

  .check {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    user-select: none;
  }

  .check input {
    margin: 0;
    accent-color: var(--accent);
  }

  .check input:focus {
    outline: none;
  }

  .summary {
    margin: 0 0 0 0.25rem;
    color: var(--text-muted);
    font-size: 0.8rem;
    font-variant-numeric: tabular-nums;
  }

  .link {
    padding: 0 0.2rem;
    border: none;
    background: none;
    color: var(--accent);
    font: inherit;
    text-decoration: underline;
    cursor: pointer;
  }

  .hidden-pick {
    color: var(--text-muted);
  }
</style>
