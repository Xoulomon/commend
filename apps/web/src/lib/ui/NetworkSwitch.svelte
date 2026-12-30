<script lang="ts">
  import { goto } from '$app/navigation';
  import Dialog from './Dialog.svelte';
  import type { NetworkName } from '@commend/core/networks';

  /** Two networks side by side. Moving to real money asks once per browser. */
  let {
    current,
    hrefs,
  }: { current: NetworkName; hrefs: { testnet: string; mainnet: string | null } } = $props();
  const KEY = 'commend:mainnet-agreed';
  let asking = $state(false);

  function choose(event: MouseEvent) {
    if (current === 'mainnet' || localStorage.getItem(KEY)) return;
    event.preventDefault();
    asking = true;
  }
  async function agree() {
    localStorage.setItem(KEY, '1');
    asking = false;
    // eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved by whoever passes it
    await goto(hrefs.mainnet!);
  }
</script>

<!-- The links are resolved by whoever passes them in. -->
<!-- eslint-disable svelte/no-navigation-without-resolve -->
<nav aria-label="Network">
  <a
    href={hrefs.testnet}
    data-network="testnet"
    aria-current={current === 'testnet' ? 'true' : undefined}
  >
    <b>Testnet:</b> play money
  </a>
  {#if hrefs.mainnet}
    <a
      href={hrefs.mainnet}
      data-network="mainnet"
      aria-current={current === 'mainnet' ? 'true' : undefined}
      onclick={choose}
    >
      <b>Mainnet:</b> real money
    </a>
  {:else}
    <span class="off" data-network="mainnet" role="link" aria-disabled="true">
      <b>Mainnet:</b> not available yet
    </span>
  {/if}
</nav>

<Dialog bind:open={asking} title="Switch to mainnet?">
  <p>Tips on mainnet use real money. Switch to mainnet?</p>
  <div class="row">
    <button class="button primary" type="button" onclick={agree}>Switch to mainnet</button>
    <button class="button" type="button" onclick={() => (asking = false)}>Stay on testnet</button>
  </div>
</Dialog>

<style>
  nav {
    display: flex;
    font-size: 14px;
    line-height: 1.2;
  }
  nav > * {
    display: block;
    padding: 6px 10px;
    border: 2px solid transparent;
    background: var(--ground) var(--texture);
    color: var(--ink);
    text-decoration: none;
    opacity: 0.8;
  }
  nav > :first-child {
    border-radius: 6px 0 0 6px;
  }
  nav > :last-child {
    border-radius: 0 6px 6px 0;
  }
  a:hover {
    opacity: 1;
    text-decoration: underline;
  }
  [aria-current] {
    border-color: #fff;
    opacity: 1;
  }
  .off {
    background: none;
    color: #fff;
    border: 2px dashed rgb(255 255 255 / 60%);
    opacity: 1;
    cursor: not-allowed;
  }
  b {
    display: block;
    font-weight: 600;
  }
  @media (min-width: 1100px) {
    b {
      display: inline;
    }
    nav > * {
      padding: 9px 12px;
    }
  }
</style>
