<script lang="ts">
  import { untrack } from 'svelte';
  import { resolve } from '$app/paths';
  import { follow } from '#lib/live.ts';
  import Avatar from '#lib/ui/Avatar.svelte';
  import Slips from '#lib/ui/Slips.svelte';
  import Totals from '#lib/ui/Totals.svelte';

  let { data } = $props();
  const { network, login } = $derived(data);
  // Only someone who contributed to a thread can be tipped, so start from one where they did.
  const thread = $derived(data.toThem[0]?.thread?.url);
  const tip = $derived(
    resolve('/[network=network]/tip', { network }) +
      (thread ? `?thread=${encodeURIComponent(thread)}&to=${encodeURIComponent(login)}` : ''),
  );
  $effect(() =>
    follow(
      network,
      untrack(() => data.stamp),
    ),
  );
</script>

<svelte:head><title>@{login}</title></svelte:head>

<div class="section stack">
  <h1><Avatar {login} url={data.avatarUrl} size={64} /> {login}</h1>
  {#if data.received}
    <div class="wide">
      <Totals line={data.received} board="received" title="Received, all time" />
    </div>
  {/if}
  {#if data.given}
    <div class="wide"><Totals line={data.given} board="given" title="Given, all time" /></div>
  {/if}
  <div class="row">
    <!-- eslint-disable svelte/no-navigation-without-resolve -- resolved above; GitHub -->
    <a class="button primary" href={tip} target="_blank" rel="noopener">Tip @{login}</a>
    <a class="button" href="https://github.com/{login}" target="_blank" rel="noopener">
      See them on GitHub
    </a>
    <!-- eslint-enable svelte/no-navigation-without-resolve -->
  </div>
</div>
{#if data.toThem.length > 0}
  <section class="section stack">
    <h2>Newest tips received</h2>
    <Slips tips={data.toThem} {network} />
  </section>
{/if}
{#if data.fromThem.length > 0}
  <section class="section stack">
    <h2>Newest tips given</h2>
    <Slips tips={data.fromThem} {network} />
  </section>
{/if}

<style>
  h1 {
    display: flex;
    gap: 16px;
    align-items: center;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  @media (min-width: 768px) {
    h1 {
      font-size: 72px;
    }
  }
</style>
