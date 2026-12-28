<script lang="ts">
  import { page } from '$app/state';
  import { resolve } from '$app/paths';
  import Frame from '#lib/ui/Frame.svelte';

  const network = $derived(
    page.url.pathname.startsWith('/mainnet') && page.data.isMainnetOn ? 'mainnet' : 'testnet',
  );
</script>

<svelte:head><title>{page.status === 404 ? 'Not found' : 'Not available'}</title></svelte:head>

<Frame
  {network}
  user={page.data.user ?? null}
  isMainnetOn={page.data.isMainnetOn ?? false}
  isDemo={page.data.isDemo ?? false}
>
  <div class="section stack">
    <h1>{page.status === 404 ? 'Not found' : 'Not right now'}</h1>
    <p class="lead">{page.error?.message}</p>
    <div class="row">
      {#if page.status !== 404}
        <button class="button primary" type="button" onclick={() => location.reload()}>
          Try again
        </button>
      {/if}
      <a class="button" href={resolve('/[network=network]', { network })}>Go to the board</a>
    </div>
  </div>
</Frame>
