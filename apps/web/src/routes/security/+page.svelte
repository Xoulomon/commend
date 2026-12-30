<script lang="ts">
  import Frame from '#lib/ui/Frame.svelte';

  let { data } = $props();
  const [first, ...rest] = $derived(data.sections);
  type Block = (typeof data.sections)[number]['blocks'][number];
</script>

<svelte:head><title>Security</title></svelte:head>

{#snippet words(pieces: Extract<Block, { kind: 'list' | 'text' }>['items'][number])}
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
  {#each blocks as block, at (at)}
    {#if block.kind === 'table'}
      <table>
        <thead>
          <tr>
            {#each block.rows[0]! as cell, index (index)}<th scope="col">
                {@render words(cell)}
              </th>{/each}
          </tr>
        </thead>
        <tbody>
          {#each block.rows.slice(1) as [name, ...cells], index (index)}
            <tr>
              <th scope="row">{@render words(name!)}</th>
              {#each cells as cell, column (column)}<td>{@render words(cell)}</td>{/each}
            </tr>
          {/each}
        </tbody>
      </table>
    {:else if block.kind === 'list'}
      <ul class="prose">
        {#each block.items as pieces, index (index)}<li>{@render words(pieces)}</li>{/each}
      </ul>
    {:else}
      <p class="prose">{@render words(block.items[0]!)}</p>
    {/if}
  {/each}
{/snippet}

<Frame network="testnet" user={data.user} isMainnetOn={data.isMainnetOn} isDemo={data.isDemo}>
  <div class="section stack">
    <h1>{first!.title}</h1>
    {@render body(first!.blocks)}
  </div>
  {#each rest as { title, id, blocks } (id)}
    <section class="section part" {id}>
      <h2>{title}</h2>
      <div class="stack">{@render body(blocks)}</div>
    </section>
  {/each}
</Frame>

<style>
  table {
    border-collapse: collapse;
    text-align: left;
  }
  th,
  td {
    width: 60%;
    padding: 8px 0;
    border-top: 1px solid var(--line);
    vertical-align: top;
    font-weight: 400;
  }
  th:first-child {
    width: 40%;
    padding-right: 16px;
    font-weight: 600;
  }
  thead th {
    border: 0;
    font-weight: 600;
  }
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
