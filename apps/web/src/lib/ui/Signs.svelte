<script lang="ts">
  import type { Signing } from '../signing.svelte.ts';
  import Status from './Status.svelte';
  /** How a signature is going. */
  let { signing }: { signing: Signing } = $props();
</script>

{#if signing.doing}
  <Status tone="working">{signing.doing}</Status>
{:else if signing.problem}
  <Status tone="fault">{signing.problem}</Status>
{:else if signing.notice}
  <Status>{signing.notice}</Status>
{/if}
