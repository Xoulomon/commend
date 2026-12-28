<script lang="ts">
  import { shortAddress } from '../format.ts';
  import {
    connect,
    findWallets,
    wallet,
    type Choice,
    type Connected,
    type WalletOptions,
  } from '../wallet.svelte.ts';
  import Dialog from './Dialog.svelte';
  import Status from './Status.svelte';

  /** Connects a wallet. With `onpick` it hands the wallet over instead of keeping it as the main one. */
  let {
    options,
    label = 'Connect a wallet',
    primary = true,
    onpick,
  }: {
    options: WalletOptions;
    label?: string;
    primary?: boolean;
    onpick?: (picked: Connected) => void;
  } = $props();

  let open = $state(false);
  let choices = $state<Choice[] | null>(null);
  let trying = $state<string | null>(null);
  let problem = $state<string | null>(null);

  async function show() {
    open = true;
    problem = null;
    choices = null;
    choices = await findWallets(options);
  }
  async function choose({ id, name }: Choice) {
    trying = id;
    problem = null;
    try {
      const picked = await connect(options, id);
      if (onpick) onpick(picked);
      else wallet.use(picked);
      open = false;
    } catch (error) {
      const { message } = (error ?? {}) as { message?: string };
      problem = `${name} didn't connect. ${message ?? ''}`;
    } finally {
      trying = null;
    }
  }
</script>

{#if wallet.current && !onpick}
  <p class="row">
    <span>Wallet <span class="mono">{shortAddress(wallet.current.address)}</span></span>
    <button class="link small" type="button" onclick={show}>Use another</button>
  </p>
{:else}
  <button class={['button', { primary }]} type="button" onclick={show}>{label}</button>
{/if}

<Dialog bind:open title="Choose a wallet">
  <p>Commend sees its address. It can't move anything until you sign.</p>
  {#if choices}
    <ul class="wide">
      {#each choices as choice (choice.id)}
        <li>
          {#if choice.isAvailable}
            <button type="button" disabled={trying !== null} onclick={() => choose(choice)}>
              <b>{choice.name}</b>
              <span>{trying === choice.id ? 'Answer in the wallet' : 'Connect'}</span>
            </button>
          {:else}
            <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- another site -->
            <a href={choice.site} target="_blank" rel="noreferrer">
              <b>{choice.name}</b> <span>Not installed. Get it</span>
            </a>
          {/if}
        </li>
      {/each}
    </ul>
  {:else}
    <Status tone="working">Looking for wallets in this browser</Status>
  {/if}
  {#if problem}<Status tone="fault">{problem}</Status>{/if}
  <button class="button" type="button" onclick={() => (open = false)}>Not now</button>
</Dialog>

<style>
  li {
    border-top: 1px solid var(--line);
  }
  li:last-child {
    border-bottom: 1px solid var(--line);
  }
  li > * {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
    width: 100%;
    min-height: 48px;
    padding: 8px 4px;
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    text-align: left;
    text-decoration: none;
    cursor: pointer;
  }
  li > :hover {
    background: var(--line);
    color: var(--court-deep);
  }
  li span {
    font-size: 14px;
    text-align: right;
  }
</style>
