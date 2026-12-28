<script lang="ts">
  let { text, what }: { text: string; what: string } = $props();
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
  <span aria-live="polite">{said}</span><span class="unseen">&nbsp;{what}</span>
</button>
