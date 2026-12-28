<script lang="ts">
  import type { Snippet } from 'svelte';
  /** One line that says what is happening, also to a screen reader. Errors bring their own paper. */
  let { tone = 'plain', children }: { tone?: 'plain' | 'working' | 'fault'; children?: Snippet } =
    $props();
</script>

<div
  class={['status', { working: tone === 'working' }]}
  role={tone === 'fault' ? 'alert' : 'status'}
>
  {#if children}<p class={{ fault: tone === 'fault' }}>{@render children()}</p>{/if}
</div>

<style>
  .status:empty {
    display: none;
  }
  .working p {
    padding-left: 22px;
    position: relative;
  }
  .working p::before {
    content: '';
    position: absolute;
    left: 0;
    top: 3px;
    width: 10px;
    height: 18px;
    border-block: 8px solid currentcolor;
    animation: busy 640ms steps(2) infinite;
  }
</style>
