<script lang="ts">
  import type { Sort } from '@commend/core/boards';
  import type { Figure } from '../figures.ts';
  import Avatar from './Avatar.svelte';
  import Digits from './Digits.svelte';
  /** One line of the scoreboard: the figure it is ranked by, large, and the other three. The leader
   * gets more room. Without a name it is a line still to come. */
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
      grid-template-columns: 28px 1fr auto auto;
      column-gap: 20px;
      padding: 12px 20px;
    }
    .rank {
      font-size: 28px;
    }
    .figure {
      grid-column: 4;
    }
    .others {
      grid-area: 1 / 3;
      flex-wrap: nowrap;
      gap: 20px;
    }
    .others > span {
      flex-direction: column;
      align-items: flex-end;
      gap: 4px;
    }
    /* Wide enough for most figures, so that they line up from row to row. */
    .others .tippers,
    .others .tips {
      min-width: 48px;
    }
    .others .value {
      min-width: 112px;
    }
    .others .latest {
      min-width: 64px;
    }
    .leader {
      grid-template-columns: 28px 1fr auto;
      grid-template-rows: auto auto;
      padding-block: 20px;
    }
    .leader b {
      font-size: 44px;
      font-weight: 800;
    }
    .leader .figure {
      grid-area: 1 / 3 / span 2;
    }
    .leader .others {
      grid-area: 2 / 2;
      gap: 28px;
    }
    .leader .others > span {
      flex-direction: row;
      align-items: center;
      gap: 8px;
      min-width: 0;
    }
  }
</style>
