<script lang="ts">
  import type { NetworkName } from '@commend/core/networks';
  import type { TipView } from '../server/views.ts';
  import TipSlip from './TipSlip.svelte';
  /** Tips, newest first. One that wasn't here at the start slides in. */
  let { tips, network }: { tips: TipView[]; network: NetworkName } = $props();
  // svelte-ignore state_referenced_locally
  const first = new Set(tips.map(({ id }) => id));
</script>

<ul>
  {#each tips as tip (tip.id)}
    <li><TipSlip {tip} {network} arriving={!first.has(tip.id)} /></li>
  {/each}
</ul>

<style>
  ul {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 280px), 1fr));
    gap: 16px;
    justify-self: stretch;
  }
</style>
