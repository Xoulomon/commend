<script lang="ts">
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import type { NetworkName } from '@commend/core/networks';
  import CopyButton from './CopyButton.svelte';
  /** The README badge, and what to paste to get it. */
  let { owner, repo, network }: { owner: string; repo: string; network: NetworkName } = $props();
  const at = $derived({ network, owner, repo });
  const image = $derived(resolve('/badge/[network=network]/[owner]/[repo].svg', at));
  const target = $derived(resolve('/[network=network]/r/[owner]/[repo]', at));
  const { origin } = $derived(page.url);
  const markdown = $derived(`[![Tips on Commend](${origin}${image})](${origin}${target})`);
</script>

<div>
  <p><img src={image} alt="Badge for {owner}/{repo}" height="24" /></p>
  <p>
    <code>{markdown}</code>
  </p>
  <CopyButton text={markdown} what="Markdown" isNamed />
</div>

<style>
  div {
    display: grid;
    gap: 8px;
    justify-items: start;
    min-width: 0;
  }
  img {
    display: block;
  }
</style>
