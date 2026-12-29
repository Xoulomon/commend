<script lang="ts">
  import { resolve } from '$app/paths';
  import { call } from '#lib/api.ts';
  import { dayAndTime } from '#lib/format.ts';
  import { wallet } from '#lib/wallet.svelte.ts';
  import Avatar from '#lib/ui/Avatar.svelte';
  import Dialog from '#lib/ui/Dialog.svelte';
  import Status from '#lib/ui/Status.svelte';

  let { data } = $props();
  let asking = $state(false);
  let isDeleting = $state(false);
  let problem = $state<string | null>(null);
  const openTabs = $derived(data.openTabs ?? []);

  async function remove() {
    isDeleting = true;
    problem = null;
    try {
      await call('DELETE', '/api/me');
      wallet.forget();
      location.assign(resolve('/[network=network]', { network: data.network }));
    } catch (error) {
      problem = (error as Error).message;
      asking = false;
      isDeleting = false;
    }
  }
</script>

<svelte:head><title>Account</title></svelte:head>

<div class="section stack">
  <h1>Account</h1>
  {#if data.user}
    <p class="row lead">
      <Avatar login={data.user.login} url={data.user.avatarUrl} size={44} /> Signed in as @{data
        .user.login}
    </p>
  {/if}
  <form method="POST" action={resolve('/auth/logout')} onsubmit={() => wallet.forget()}>
    <button class="button">Sign out</button>
  </form>
</div>
<div class="section stack">
  <h2>Browser extension</h2>
  {#if data.extensions.length > 0}
    <p class="prose">
      {data.extensions.length === 1 ? 'One connection' : `${data.extensions.length} connections`},
      the latest until {dayAndTime(data.extensions[0]!)}. It can post tips as you, inside your
      limits.
    </p>
    <form method="POST" action="?/disconnect">
      <button class="button">Disconnect all</button>
    </form>
  {:else if !data.hasDownload}
    <p>The browser extension isn't available yet.</p>
  {:else}
    <p>No extension is connected.</p>
    <a class="button" href={resolve('/extension')} target="_blank" rel="noopener">
      Get the extension
    </a>
  {/if}
</div>
<div class="section stack">
  <h2>Delete my account</h2>
  <p class="prose">
    This removes your name, picture, GitHub access, notes and sessions, and shows "Deleted user" on
    past tips. Records on Stellar can't be deleted, by us or anyone: they hold your GitHub number
    and your wallet address.
  </p>
  {#if openTabs.length > 0}
    <p class="prose">
      <b>Revoke your Tabs first ({openTabs.join(', ')}).</b> Deleting your account doesn't cancel them.
    </p>
    <a
      class="button"
      href={resolve('/[network=network]/settings/sending', { network: data.network })}
    >
      Go to sending limits
    </a>
  {:else}
    <button class="button danger" type="button" onclick={() => (asking = true)}>
      Delete my account
    </button>
  {/if}
  {#if problem}<Status tone="fault">{problem}</Status>{/if}
</div>

<Dialog bind:open={asking} title="Delete this account">
  <p>
    It can't be undone. Tips that wait for you stay in the contract, and you can still claim them by
    signing in again.
  </p>
  <div class="row">
    <button
      class="button danger"
      type="button"
      disabled={isDeleting}
      aria-busy={isDeleting}
      onclick={remove}
    >
      Delete my account
    </button>
    <button class="button" type="button" onclick={() => (asking = false)}>Keep it</button>
  </div>
</Dialog>
