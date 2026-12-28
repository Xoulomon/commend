<script lang="ts">
  import Avatar from './Avatar.svelte';
  import Digits from './Digits.svelte';
  /** One line of the scoreboard. On a phone the lesser figures fold in underneath. */
  let {
    rank,
    name,
    avatar = null,
    figure,
    others,
    blank = false,
  }: {
    rank: number;
    name: string;
    avatar?: string | null;
    figure: { label: string; value: string };
    others: { label: string; value: string }[];
    blank?: boolean;
  } = $props();
</script>

<li>
  <span class="rank">{rank}</span>
  <span class="name">
    {#if blank}<span class="gap"></span>{:else}<Avatar login={name} url={avatar} /><b>
        {name}
      </b>{/if}
  </span>
  <dl>
    {#each others as { label, value } (label)}
      <div>
        <dt>{label}</dt>
        <dd>{blank ? '' : value}</dd>
      </div>
    {/each}
  </dl>
  <span class="figure">
    <Digits value={figure.value} size="small" {blank} />
    <span class="unseen">{figure.label}</span>
  </span>
</li>

<style>
  li {
    display: grid;
    grid-template-columns: 20px 1fr auto;
    gap: 4px 12px;
    align-items: center;
    padding: 10px 12px;
    color: #fff;
  }
  li:nth-child(odd) {
    background: rgb(255 255 255 / 4%);
  }
  .rank {
    font: 700 20px/1 var(--condensed);
    text-align: right;
  }
  .name {
    display: flex;
    gap: 10px;
    align-items: center;
    min-width: 0;
    min-height: 32px;
  }
  b {
    font: 700 28px/1.1 var(--condensed);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .gap {
    width: 45%;
    height: 32px;
    border-radius: 3px;
    background: var(--tile);
  }
  dl {
    grid-column: 2 / -1;
    grid-row: 2;
    display: flex;
    gap: 16px;
    font-size: 14px;
  }
  dl div {
    display: flex;
    flex-direction: row-reverse;
    justify-content: flex-end;
    gap: 5px;
  }
  .figure {
    text-align: right;
  }
  @media (min-width: 768px) {
    li {
      grid-template-columns: 28px 1fr auto 150px;
      padding: 8px 16px;
    }
    dl {
      grid-column: 3;
      grid-row: 1;
      gap: 24px;
      font-size: 16px;
    }
    dl div {
      width: 84px;
      justify-content: flex-start;
    }
  }
</style>
