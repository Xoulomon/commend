<script lang="ts">
  import Tip from './Tip.svelte';

  /** The slip at the top right of a GitHub page. The page behind it stays usable. */
  let {
    repo,
    number,
    receiver,
    onclose,
  }: { repo: string; number: number; receiver: string; onclose: () => void } = $props();
  let panel: HTMLElement;
  $effect(() => panel.focus());
</script>

<div
  bind:this={panel}
  class="panel"
  role="dialog"
  aria-label="Tip @{receiver}"
  tabindex="-1"
  onkeydown={(event) => event.key === 'Escape' && onclose()}
>
  <Tip {repo} {number} {receiver} {onclose} />
</div>

<style>
  .panel {
    position: fixed;
    z-index: 2147483000;
    top: 16px;
    right: 16px;
    width: min(360px, calc(100vw - 32px));
    max-height: calc(100vh - 32px);
    overflow: auto;
    outline: 0;
    font: 400 16px/1.5 var(--text);
    text-align: left;
    animation: arrive 320ms ease-out;
  }
  @keyframes arrive {
    from {
      transform: translateX(48px);
      opacity: 0;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .panel {
      animation: none;
    }
  }
</style>
