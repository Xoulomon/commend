<script lang="ts">
  import Frame from '#lib/ui/Frame.svelte';

  let { data } = $props();
  const [first, ...rest] = $derived(data.sections);
  type Block = (typeof data.sections)[number]['blocks'][number];
</script>

<svelte:head><title>Security</title></svelte:head>

{#snippet words(pieces: Block['items'][number])}
  {#each pieces as { kind, text, href }, at (at)}
    {#if kind === 'strong'}<b>{text}</b>{:else if kind === 'code'}<code>
        {text}
      </code>{:else if kind === 'link'}<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- on GitHub --><a
        {href}
        target="_blank"
        rel="noopener"
      >
        {text}
      </a>{:else}{text}{/if}
  {/each}
{/snippet}
{#snippet body(blocks: Block[])}
  {#each blocks as { isList, items }, at (at)}
    {#if isList}
      <ul class="prose">
        {#each items as pieces, index (index)}<li>{@render words(pieces)}</li>{/each}
      </ul>
    {:else}
      <p class="prose">{@render words(items[0]!)}</p>
    {/if}
  {/each}
{/snippet}

<Frame network="testnet" user={data.user} isMainnetOn={data.isMainnetOn} isDemo={data.isDemo}>
  <div class="section stack">
    <h1>{first!.title}</h1>
    {@render body(first!.blocks)}
  </div>
  {#each rest as { title, blocks } (title)}
    <section class="section part">
      <h2>{title}</h2>
      <div class="stack">{@render body(blocks)}</div>
    </section>
  {/each}
</Frame>

<style>
  .part {
    display: grid;
    gap: 16px 32px;
  }
  li {
    padding-block: 8px;
    border-top: 1px solid var(--line);
  }
  @media (min-width: 1024px) {
    .part {
      grid-template-columns: 1fr 2fr;
    }
  }
</style>
