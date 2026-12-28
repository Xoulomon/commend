<script lang="ts">
  import { figuresOf } from '#lib/figures.ts';
  import Avatar from '#lib/ui/Avatar.svelte';
  import BoardRow from '#lib/ui/BoardRow.svelte';
  import CopyButton from '#lib/ui/CopyButton.svelte';
  import Dialog from '#lib/ui/Dialog.svelte';
  import Digits from '#lib/ui/Digits.svelte';
  import NetworkSwitch from '#lib/ui/NetworkSwitch.svelte';
  import Slip from '#lib/ui/Slip.svelte';
  import Status from '#lib/ui/Status.svelte';
  import Switch from '#lib/ui/Switch.svelte';

  let on = $state(true);
  let off = $state(false);
  let left = $state('82.50');
  let open = $state(false);
  const figures = figuresOf(
    {
      ...{ id: '1', rank: 1, name: '', avatarUrl: null, tippers: 3, tips: 7 },
      ...{ value: '1204.50', latest: '2026-12-28T12:00:00Z' },
    },
    'repositories',
  );
</script>

<svelte:head><title>Kit</title></svelte:head>

{#each [{ court: 'clay', network: 'testnet' }, { court: 'grass', network: 'mainnet' }] as const as { court, network } (court)}
  <div class="ground" data-court={court}>
    <div class="court">
      <div class="halves">
        <div class="section stack">
          <h1>{court}: {network}</h1>
          <NetworkSwitch current={network} hrefs={{ testnet: '#clay', mainnet: '#grass' }} />
          <NetworkSwitch current="testnet" hrefs={{ testnet: '#clay', mainnet: null }} />
          <div class="board wide">
            <Digits value={left} />
            <Digits value="1,204.00" size="small" />
            <Digits value="00.00" size="small" blank />
          </div>
          <button class="button" onclick={() => (left = left === '82.50' ? '77.25' : '82.50')}>
            Change the digits
          </button>
          <ol class="board list wide">
            <BoardRow rank={1} name="mina/centre-court" {figures} sort="value" />
            <BoardRow rank={2} name="a-very-long-github-login-name-here" {figures} sort="value" />
            <BoardRow rank={3} {figures} sort="value" />
          </ol>
        </div>
        <div class="section stack">
          <div class="wide">
            <Slip>
              <div class="stack">
                <h2>5 XLM</h2>
                <p class="row"><Avatar login="tunde" /> @mina to @tunde</p>
                <p class="mono">3f9a…c21e <CopyButton text="x" what="tip ID" /></p>
                <div class="row">
                  <button class="button primary">Claim it</button>
                  <button class="button">Plain</button>
                  <button class="button danger">Danger</button>
                </div>
                <div class="field wide">
                  <label for="{court}-s">On a slip</label>
                  <input id="{court}-s" value="Filled in" />
                </div>
                <Status tone="fault">That's more than your wallet holds.</Status>
              </div>
            </Slip>
          </div>
          <Status>Checked against the contract just now</Status>
          <Status tone="working">Waiting for your wallet</Status>
          <Status tone="fault">Stellar didn't respond. Nothing was sent.</Status>
        </div>
      </div>
      <div class="section stack">
        <h2>Controls</h2>
        <div class="row">
          <button class="button primary">Sign new limits</button>
          <button class="button">Change limits</button>
          <button class="button danger">Revoke USDC</button>
          <button class="button primary" disabled>Disabled</button>
          <button class="button primary" disabled aria-busy="true">Sending</button>
          <button class="button" onclick={() => (open = true)}>Open a dialog</button>
          <button class="link">A link</button>
        </div>
        <div class="fields wide">
          <div class="field">
            <label for="{court}-a">Thread</label>
            <input id="{court}-a" placeholder="https://github.com/…" />
          </div>
          <div class="field">
            <label for="{court}-b">Budget</label>
            <input id="{court}-b" class="figure" value="100.00" />
          </div>
          <div class="field">
            <label for="{court}-c">Currency</label>
            <select id="{court}-c"><option>XLM</option><option>USDC</option></select>
          </div>
          <div class="field">
            <label for="{court}-d">Per tip</label>
            <input id="{court}-d" class="figure" value="0" aria-invalid="true" />
            <p class="fault">Use a number above zero.</p>
          </div>
          <div class="field">
            <label for="{court}-e">Disabled</label>
            <input id="{court}-e" value="No cap" disabled />
          </div>
        </div>
        <div class="row">
          <Switch bind:checked={on} label="No daily cap" />
          <Switch bind:checked={off} label="No per-tip cap" />
          <Switch checked={false} label="Disabled" disabled />
        </div>
      </div>
    </div>
  </div>
{/each}
<Dialog bind:open title="Stop Commend from sending USDC?">
  <p>Tips you've already sent, or that are waiting to be claimed, won't come back.</p>
  <div class="row">
    <button class="button danger" onclick={() => (open = false)}>Revoke USDC</button>
    <button class="button" onclick={() => (open = false)}>Keep it</button>
  </div>
</Dialog>

<style>
  .board {
    display: flex;
    flex-wrap: wrap;
    gap: 16px 24px;
    align-items: flex-end;
    padding: 16px;
    background: var(--board);
  }
  .list {
    display: block;
    padding: 0;
  }
  .fields {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
    gap: 16px;
  }
</style>
