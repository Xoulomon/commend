<script lang="ts">
  import { onNavigate } from '$app/navigation';
  import { wallet } from '#lib/wallet.svelte.ts';
  import '../app.css';
  let { data, children } = $props();

  $effect(() => wallet.restore(data.wallets));

  // The new ground wipes across. Anything else just changes.
  onNavigate(({ from, to }) => {
    const before = from?.params?.network;
    const after = to?.params?.network;
    if (!document.startViewTransition || !before || !after || before === after) return;
    return new Promise((ready) => {
      const change = document.startViewTransition(async () => {
        ready();
        await new Promise((painted) => requestAnimationFrame(painted));
      });
      // Skipped when the tab is hidden, which harms nothing.
      change.ready.catch(() => {});
    });
  });
</script>

{@render children()}
