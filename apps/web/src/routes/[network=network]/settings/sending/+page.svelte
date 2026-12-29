<script lang="ts">
  import { invalidateAll } from '$app/navigation';
  import { resolve } from '$app/paths';
  import { wallet } from '#lib/wallet.svelte.ts';
  import Status from '#lib/ui/Status.svelte';
  import WalletButton from '#lib/ui/WalletButton.svelte';
  import Tab from './Tab.svelte';

  let { data } = $props();
  // Open Tabs first, and one empty place for each currency without one.
  const places = $derived([
    ...data.tabs.map((tab) => ({ currency: tab.currency, tab, key: tab.currency + tab.owner })),
    ...data.currencies
      .filter((code) => !data.tabs.some(({ currency }) => currency === code))
      .map((currency) => ({ currency, tab: null, key: currency })),
  ]);
</script>

<svelte:head><title>Sending limits</title></svelte:head>

<div class="section stack">
  <h1>Sending limits</h1>
  {#if data.failed}
    <Status tone="fault">
      Stellar didn't answer, so we can't show your limits. They still apply, and nothing changed.
    </Status>
    <button class="button" type="button" onclick={() => invalidateAll()}>Try again</button>
  {:else}
    {#if data.tabs.length === 0}
      <p class="lead">
        A Tab lets Commend send tips from your wallet, up to limits you choose. Your money stays in
        your wallet until a tip goes out.
      </p>
    {/if}
    <p>
      The contract enforces these limits, not this website. <a
        href={resolve('/security')}
        target="_blank"
        rel="noopener"
      >
        What you are trusting
      </a>
    </p>
    <WalletButton options={data.wallets} />
  {/if}
</div>
{#if !data.failed}
  {#each places as { currency, tab, key } (key)}
    <Tab {currency} {tab} target={data.target} options={data.wallets} connected={wallet.current} />
  {/each}
{/if}
