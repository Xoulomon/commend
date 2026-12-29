<script lang="ts">
  /** `isNamed` shows what is copied, where nothing beside the button says it. */
  let { text, what, isNamed = false }: { text: string; what: string; isNamed?: boolean } = $props();
  let said = $state('Copy');
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      said = 'Copied';
    } catch {
      said = 'Select it to copy';
    }
    setTimeout(() => (said = 'Copy'), 2000);
  }
</script>

<button class="link small" type="button" onclick={copy}>
  <span aria-live="polite">{said}</span><span class={{ unseen: !isNamed || said !== 'Copy' }}>
    &nbsp;{what}
  </span>
</button>
