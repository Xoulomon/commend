<script lang="ts">
  import type { Sort } from '@commend/core/boards';
  import type { Figure } from '../figures.ts';
  import Avatar from './Avatar.svelte';
  import Digits from './Digits.svelte';
  /** One line of the scoreboard: the figure it is ranked by, large, and the other three. On wide
   * screens every line shares the board's columns, and the headings name them. Without a name it is a
   * line still to come. */
  let {
    rank,
    name = null,
    href = '',
    avatar = null,
    figures,
    sort,
  }: {
    rank: number;
    name?: string | null;
    href?: string;
    avatar?: string | null;
    figures: Figure[];
    sort: Sort;
  } = $props();
  const ranked = $derived(figures.find((figure) => figure.sort === sort)!);
  const others = $derived(figures.filter((figure) => figure.sort !== sort));
  const [owner, repo] = $derived((name ?? '').split('/'));
</script>

<li class={{ leader: rank === 1 }}>
  <span class="rank"><span class="unseen">Rank </span>{rank}</span>
  {#if name === null}
    <span class="gap"></span>
  {:else}
    <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved by the board -->
    <a {href} title={name}>
      {#if repo === undefined}<Avatar login={name} url={avatar} />{/if}
      <b>
        {#if repo}<span class="owner">{owner}/</span>{repo}{:else}{name}{/if}
      </b>
    </a>
  {/if}
  <span class="figure">
    <Digits value={ranked.text} size={rank === 1 ? 'leading' : 'listed'} blank={name === null} />
    <span class="label">{ranked.label}</span>
  </span>
  <span class="others">
    {#each others as { sort: kind, label, text } (kind)}
      <span class={kind}>
        <Digits value={text} size="small" blank={name === null} />
        <span class="label">{label}</span>
      </span>
    {/each}
  </span>
</li>

<style>
  li {
    display: grid;
    grid-template-columns: 20px 1fr auto;
    gap: 6px 12px;
    align-items: center;
    padding: 12px;
    border-top: 1px solid rgb(255 255 255 / 22%);
  }
  /* The row under the pointer lights up, digits and all. */
  li:has(a) {
    position: relative;
    transition: background-color 120ms;
  }
  li:has(a:hover) {
    background: #222226;
  }
  li:has(a:hover) :global(.digits),
  li:has(a:hover) .rank {
    color: var(--ball);
  }
  a::after {
    content: '';
    position: absolute;
    inset: 0;
  }
  .rank {
    font: 700 20px/1 var(--condensed);
    text-align: right;
  }
  a {
    display: flex;
    gap: 10px;
    align-items: center;
    min-width: 0;
    min-height: 44px;
    text-decoration: none;
  }
  b {
    font: 700 28px/1.1 var(--condensed);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  a:hover b {
    text-decoration: underline;
    text-decoration-thickness: 3px;
    text-underline-offset: 4px;
  }
  .owner {
    font-weight: 400;
  }
  .gap {
    width: 45%;
    height: 32px;
    border-radius: 3px;
    background: var(--tile);
  }
  .label {
    font-size: 14px;
    line-height: 1.2;
    white-space: nowrap;
  }
  .figure {
    display: grid;
    justify-items: end;
    gap: 4px;
  }
  .others {
    grid-column: 2 / -1;
    display: flex;
    flex-wrap: wrap;
    gap: 4px 16px;
  }
  .others > span {
    display: flex;
    gap: 6px;
    align-items: center;
  }
  /* There a date speaks for itself. */
  @media (max-width: 767px) {
    .others .latest .label {
      position: absolute;
      clip-path: inset(50%);
    }
  }
  @media (min-width: 768px) {
    li {
      grid-column: 1 / -1;
      grid-template-columns: subgrid;
      /* The board's own gap, so that the figures stand under their headings. */
      column-gap: normal;
      padding: 12px 20px;
    }
    .rank {
      font-size: 28px;
    }
    .others {
      display: contents;
    }
    .figure,
    .others > span {
      display: block;
      text-align: right;
    }
    .figure {
      grid-area: 1 / 6;
    }
    /* The headings say it once for everyone who can see them. */
    .label {
      position: absolute;
      clip-path: inset(50%);
    }
    .leader {
      padding-block: 20px;
    }
    .leader b {
      font-size: 44px;
      font-weight: 800;
    }
  }
</style>
