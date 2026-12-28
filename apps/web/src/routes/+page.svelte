<script lang="ts">
  import { resolve } from '$app/paths';
  import { APP_NAME } from '@commend/core/app';

  let { data } = $props();
</script>

<svelte:head><title>{APP_NAME}</title></svelte:head>

<h1>{APP_NAME}</h1>
<p>The scoreboard isn't built yet. <a href={resolve('/healthz')}>Server health</a></p>
{#if data.setup?.error}
  <p>
    The demo can't finish its setup yet. It stopped at "{data.setup.step}": {data.setup.error}. It
    keeps trying; reload this page in a minute.
  </p>
{:else if data.setup && !data.setup.ready}
  <p>The demo is setting itself up on the Stellar testnet. Now: {data.setup.step}.</p>
{/if}
