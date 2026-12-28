<script lang="ts">
  import { resolve } from '$app/paths';
  import { APP_NAME } from '@commend/core/app';
</script>

<svelte:head><title>{APP_NAME}</title></svelte:head>

<h1>{APP_NAME}</h1>
<p>The scoreboard isn't built yet. <a href={resolve('/healthz')}>Server health</a></p>
