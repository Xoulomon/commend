<script lang="ts">
  import { resolve } from '$app/paths';
  import type { NetworkName } from '@commend/core/networks';
  import type { TipView } from '../server/views.ts';
  import { day } from '../format.ts';
  import { sender, stateWord } from '../tips.ts';
  import Slip from './Slip.svelte';

  /** A tip in a list. The whole story is on its receipt. */
  let {
    tip,
    network,
    arriving = false,
  }: { tip: TipView; network: NetworkName; arriving?: boolean } = $props();
</script>

<Slip {arriving} leans>
  <a href={resolve('/[network=network]/tip/[id]', { network, id: tip.id })}>
    <b>{tip.amount} <span>{tip.currency}</span></b>
    <span class="state">{stateWord(tip.state)}</span>
    <span class="who">{sender(tip)} to @{tip.to}</span>
    <span class="why">
      {tip.reason ?? 'Tip'}{#if tip.thread}, {tip.thread.label.split('#')[0]}{/if}
      <span class="when">{day(tip.at)}</span>
    </span>
  </a>
</Slip>

<style>
  a {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 2px 12px;
    align-items: baseline;
    color: inherit;
    text-decoration: none;
  }
  b {
    font: 800 44px/1 var(--condensed);
    white-space: nowrap;
  }
  b span {
    font-size: 28px;
  }
  .state {
    font-weight: 600;
  }
  .who,
  .why {
    grid-column: 1 / -1;
    padding-top: 6px;
    border-top: 1px solid var(--ink);
    overflow-wrap: anywhere;
  }
  .why {
    display: flex;
    justify-content: space-between;
    gap: 12px;
    border-color: #c9cfcb;
    color: var(--ink-soft);
    font-size: 14px;
  }
  .when {
    white-space: nowrap;
  }
  a:hover .who {
    text-decoration: underline;
    text-underline-offset: 3px;
  }
</style>
