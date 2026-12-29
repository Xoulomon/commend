<script lang="ts">
  import { untrack } from 'svelte';
  import { resolve } from '$app/paths';
  import { follow } from '#lib/live.ts';
  import Badge from '#lib/ui/Badge.svelte';
  import Slips from '#lib/ui/Slips.svelte';
  import Totals from '#lib/ui/Totals.svelte';

  let { data } = $props();
  const { network, owner, repo } = $derived(data);
  // Any thread here will do as a start. The newest one is the likeliest.
  const thread = $derived(data.tips[0]?.thread?.url);
  const tip = $derived(
    resolve('/[network=network]/tip', { network }) +
      (thread ? `?thread=${encodeURIComponent(thread)}` : ''),
  );
  $effect(() =>
    follow(
      network,
      untrack(() => data.stamp),
    ),
  );
</script>

<svelte:head><title>{owner}/{repo}</title></svelte:head>

<div class="halves">
  <div class="section stack">
    <h1><span>{owner}/</span>{repo}</h1>
    {#if data.line}
      <div class="wide">
        <Totals line={data.line} board="repositories" title="Tips here, all time" />
      </div>
    {:else}
      <p class="lead">No tips here yet. Send the first one.</p>
    {/if}
    <div class="row">
      <!-- eslint-disable svelte/no-navigation-without-resolve -- resolved above; GitHub -->
      <a class="button primary" href={tip} target="_blank" rel="noopener">Tip someone here</a>
      <a class="button" href="https://github.com/{owner}/{repo}" target="_blank" rel="noopener">
        See it on GitHub
      </a>
      <!-- eslint-enable svelte/no-navigation-without-resolve -->
    </div>
  </div>
  <section class="section stack">
    <h2>Badge for the README</h2>
    <Badge {owner} {repo} {network} />
  </section>
</div>
{#if data.tips.length > 0}
  <section class="section stack">
    <h2>Newest tips</h2>
    <Slips tips={data.tips} {network} />
  </section>
{/if}

<style>
  h1 {
    overflow-wrap: anywhere;
  }
  h1 span {
    font-weight: 400;
  }
  @media (min-width: 768px) {
    h1 {
      font-size: 72px;
    }
  }
</style>
