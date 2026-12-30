<script lang="ts">
  import type { Snippet } from 'svelte';
  let {
    open = $bindable(false),
    title,
    children,
  }: { open?: boolean; title: string; children: Snippet } = $props();
  let element: HTMLDialogElement;
  const id = $props.id();
  $effect(() => {
    if (open && !element.open) element.showModal();
    if (!open && element.open) element.close();
  });
</script>

<dialog class="dark" bind:this={element} aria-labelledby={id} onclose={() => (open = false)}>
  {#if open}
    <div class="stack">
      <h2 {id}>{title}</h2>
      {@render children()}
    </div>
  {/if}
</dialog>

<style>
  dialog {
    width: min(480px, calc(100vw - 24px));
    max-height: calc(100dvh - 24px);
    padding: 24px;
    border: var(--rule);
    background: var(--black);
    color: var(--line);
  }
  dialog::backdrop {
    background: rgb(0 0 0 / 60%);
  }
  .stack {
    gap: 20px;
  }
</style>
