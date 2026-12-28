<script lang="ts">
  /** The picture is decoration, since the name always stands beside it. */
  let {
    login,
    url = null,
    size = 32,
  }: { login: string; url?: string | null; size?: number } = $props();
</script>

{#if url}
  <img src={url} alt="" width={size} height={size} loading="lazy" />
{:else}
  <span aria-hidden="true" style:--size="{size}px">{login[0]}</span>
{/if}

<style>
  img,
  span {
    flex: none;
    border-radius: 3px;
  }
  span {
    display: inline-grid;
    place-items: center;
    width: var(--size);
    height: var(--size);
    background: var(--tile);
    color: #fff;
    font: 700 calc(var(--size) * 0.68) / 1 var(--condensed);
  }
</style>
