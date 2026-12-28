<script lang="ts">
  /** A figure on split-flap tiles. Only the characters that change flip, right to left in place. */
  let {
    value,
    size = 'large',
    blank = false,
  }: { value: string; size?: 'large' | 'leading' | 'listed' | 'small'; blank?: boolean } = $props();

  // svelte-ignore state_referenced_locally
  let shown = $state.raw({ now: value, was: value });
  $effect.pre(() => {
    if (value !== shown.now) shown = { now: value, was: shown.now };
  });
  // Lined up from the right, so that 9 becoming 10 changes one tile and adds one.
  const tiles = $derived(
    [...shown.now].map((now, index, all) => ({
      now,
      was: shown.was.at(index - all.length) ?? ' ',
      key: all.length - index,
    })),
  );
</script>

<span class={['digits', size]}>
  <span class="unseen">{blank ? 'Loading' : value}</span>
  <span class="tiles" aria-hidden="true">
    {#each tiles as { now, was, key } (key)}
      {#if /\d/.test(now)}
        {#key now + was}
          <span class={['tile', { flips: was !== now }]} style:--turn="{(key % 12) * 40}ms">
            <b>{blank ? '\u00a0' : now}</b>
            {#if was !== now}
              <i class="old bottom"><b>{was}</b></i>
              <i class="old top"><b>{was}</b></i>
              <i class="new bottom"><b>{now}</b></i>
            {/if}
          </span>
        {/key}
      {:else}
        <span class={['mark', { blank }]}>{now}</span>
      {/if}
    {/each}
  </span>
</span>

<style>
  .digits {
    display: inline-block;
    font: 800 var(--size) / 1 var(--condensed);
    white-space: nowrap;
    color: #fff;
  }
  .large {
    --size: 44px;
  }
  .leading {
    --size: 34px;
  }
  .listed {
    --size: 28px;
  }
  .small {
    --size: 20px;
  }
  @media (min-width: 768px) {
    .large,
    .leading {
      --size: 72px;
    }
    .listed {
      --size: 44px;
    }
    .small {
      --size: 28px;
    }
  }
  .tiles {
    display: inline-flex;
    gap: max(2px, 0.04em);
    align-items: flex-end;
  }
  .tile {
    position: relative;
    display: inline-block;
    width: 0.56em;
    height: 1.12em;
    border-radius: 3px;
    background: var(--tile);
    text-align: center;
    perspective: 4em;
  }
  b {
    display: block;
    font-weight: inherit;
    line-height: 1.16em;
    height: 1.12em;
  }
  /* The hinge across the middle of a flap. */
  .tile::after {
    content: '';
    position: absolute;
    inset: 50% 0 auto;
    height: 1px;
    background: var(--board);
    opacity: 0.7;
  }
  .mark {
    line-height: 1.12em;
    min-width: 0.2em;
    text-align: center;
  }
  .blank {
    visibility: hidden;
  }
  /* Letters stand together, as in a word. */
  .mark + .mark {
    margin-left: calc(-1 * max(2px, 0.04em));
  }
  i {
    position: absolute;
    inset: 0;
    border-radius: 3px;
    background: var(--tile);
    font-style: normal;
  }
  .top {
    clip-path: inset(0 0 50%);
  }
  .bottom {
    clip-path: inset(50% 0 0);
  }
  .old.top {
    animation: fall 160ms var(--turn) ease-in both;
  }
  .old.bottom {
    animation: leave 1ms calc(var(--turn) + 320ms) both;
  }
  .new.bottom {
    animation: land 160ms calc(var(--turn) + 160ms) ease-out both;
  }
  .flips > b,
  .new b {
    animation: lit 1600ms var(--turn) both;
  }
  @keyframes fall {
    to {
      transform: rotateX(-90deg);
    }
  }
  @keyframes land {
    from {
      transform: rotateX(90deg);
    }
  }
  @keyframes leave {
    to {
      visibility: hidden;
    }
  }
  @keyframes lit {
    0%,
    70% {
      color: var(--ball);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    i {
      display: none;
    }
    .flips {
      box-shadow: 0 4px 0 var(--ball);
      animation: unlit 1ms 1600ms both !important;
    }
    @keyframes unlit {
      to {
        box-shadow: none;
      }
    }
  }
</style>
