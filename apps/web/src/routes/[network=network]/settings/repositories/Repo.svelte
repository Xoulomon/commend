<script lang="ts">
  import { invalidateAll } from '$app/navigation';
  import { call } from '#lib/api.ts';
  import Badge from '#lib/ui/Badge.svelte';
  import Dialog from '#lib/ui/Dialog.svelte';
  import Status from '#lib/ui/Status.svelte';

  let {
    repo,
    networks,
  }: {
    repo: {
      id: string;
      owner: string;
      name: string;
      network: 'testnet' | 'mainnet';
      currency: string;
      isPrivate: boolean;
    };
    networks: Record<string, string[]>;
  } = $props();

  const id = $props.id();
  // svelte-ignore state_referenced_locally
  let network = $state<string>(repo.network);
  // svelte-ignore state_referenced_locally
  let currency = $state(repo.currency);
  let asking = $state(false);
  let isSaving = $state(false);
  let said = $state<{ text: string; tone: 'plain' | 'fault' } | null>(null);
  const isChanged = $derived(network !== repo.network || currency !== repo.currency);
  const codes = $derived(networks[network] ?? []);

  $effect(() => {
    if (!codes.includes(currency)) currency = codes[0] ?? 'XLM';
  });

  function submit(event: SubmitEvent) {
    event.preventDefault();
    if (network === 'mainnet' && repo.network !== 'mainnet') asking = true;
    else void save(false);
  }
  async function save(realMoney: boolean) {
    asking = false;
    isSaving = true;
    said = null;
    try {
      await call('PATCH', `/api/repos/${repo.id}`, { network, currency, realMoney });
      said = { text: 'Saved. It applies to the next comment.', tone: 'plain' };
      await invalidateAll();
    } catch (error) {
      said = { text: (error as Error).message, tone: 'fault' };
    } finally {
      isSaving = false;
    }
  }
</script>

<section class="section">
  <h2>{repo.owner}/{repo.name}{repo.isPrivate ? ' (private)' : ''}</h2>
  <form onsubmit={submit}>
    <div class="field">
      <label for="{id}-network">Network</label>
      <select id="{id}-network" bind:value={network}>
        <option value="testnet">Testnet: play money</option>
        <option value="mainnet" disabled={!networks.mainnet}>
          Mainnet: real money{networks.mainnet ? '' : ' (not set up on this server)'}
        </option>
      </select>
    </div>
    <div class="field">
      <label for="{id}-currency">Default currency</label>
      <select id="{id}-currency" bind:value={currency}>
        {#each codes as code (code)}<option>{code}</option>{/each}
      </select>
    </div>
    <button class="button" disabled={!isChanged || isSaving} aria-busy={isSaving}>Save</button>
  </form>
  {#if said}<Status tone={said.tone}>{said.text}</Status>{/if}
  {#if !repo.isPrivate}
    <Badge owner={repo.owner} repo={repo.name} network={repo.network} />
  {/if}
</section>

<Dialog bind:open={asking} title="Use real money">
  <p>Tips in {repo.owner}/{repo.name} will use real money from now on.</p>
  <div class="row">
    <button class="button primary" type="button" onclick={() => save(true)}>Use mainnet</button>
    <button class="button" type="button" onclick={() => (asking = false)}>Stay on testnet</button>
  </div>
</Dialog>

<style>
  section {
    display: grid;
    gap: 16px;
  }
  h2 {
    overflow-wrap: anywhere;
  }
  form {
    display: grid;
    gap: 16px;
    align-items: end;
  }
  @media (min-width: 768px) {
    form {
      grid-template-columns: 2fr 1fr auto;
    }
  }
</style>
