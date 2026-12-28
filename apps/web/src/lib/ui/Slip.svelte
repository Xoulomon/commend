<script lang="ts">
  import type { Snippet } from 'svelte';
  /** An umpire's score slip, torn off at the bottom. For tips and receipts only. */
  let { children, arriving = false }: { children: Snippet; arriving?: boolean } = $props();
</script>

<div class={['shadow', { arriving }]}>
  <div class="paper on-slip">{@render children()}</div>
</div>

<style>
  .shadow {
    filter: drop-shadow(0 4px 0 rgb(0 0 0 / 28%));
    min-width: 0;
  }
  .paper {
    padding: 16px 20px 28px;
    background: var(--slip);
    /* Everything but the last 12px, then an uneven tear that repeats every 164px. */
    mask:
      linear-gradient(#000 0 0) top / 100% calc(100% - 11px) no-repeat,
      url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='164' height='12' preserveAspectRatio='none'%3E%3Cpath d='M0 0H164V6L157 9 150 5 141 8 133 4 126 10 117 6 108 7 101 11 92 6 85 8 77 3 69 9 60 7 53 10 44 5 36 7 28 11 20 6 11 8 5 4 0 6Z'/%3E%3C/svg%3E")
        bottom left / 164px 12px repeat-x;
  }
  .arriving {
    animation: arrive 320ms ease-out;
  }
  @keyframes arrive {
    from {
      transform: translateX(48px);
      opacity: 0;
    }
  }
</style>
