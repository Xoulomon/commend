<script lang="ts">
  import { invalidateAll } from '$app/navigation';
  import { post } from '#lib/api.ts';
  import { day, networkLabel, onBoard, shortAddress } from '#lib/format.ts';
  import type { TabView } from '#lib/server/views.ts';
  import { Signing, type PreparedTx } from '#lib/signing.svelte.ts';
  import type { Connected, Target, WalletOptions } from '#lib/wallet.svelte.ts';
  import Dialog from '#lib/ui/Dialog.svelte';
  import Digits from '#lib/ui/Digits.svelte';
  import Signs from '#lib/ui/Signs.svelte';
  import Status from '#lib/ui/Status.svelte';
  import Switch from '#lib/ui/Switch.svelte';

  let {
    currency,
    tab,
    target,
    options,
    connected,
  }: {
    currency: string;
    tab: TabView | null;
    target: Target;
    options: WalletOptions;
    connected: Connected | null;
  } = $props();

  const signing = new Signing();
  const id = $props.id();
  let editing = $state(false);
  let asking = $state(false);
  let revoked = $state<string | null>(null);

  let budget = $state('');
  let perTip = $state('');
  let perDay = $state('');
  let noPerTip = $state(false);
  let noPerDay = $state(false);
  let days = $state('30');

  /** PRD section 6: a sensible start for each currency. */
  const suggested = $derived(currency === 'XLM' ? ['200', '20', '60'] : ['100', '10', '30']);
  const isWrongWallet = $derived(tab !== null && connected?.address !== tab.owner);
  const next = $derived({
    perTip: noPerTip ? 'No cap' : perTip,
    perDay: noPerDay ? 'No cap' : perDay,
    endsAt: day(new Date(Date.now() + Number(days) * 86_400_000).toISOString()),
  });

  // The size of the budget comes from an event, which is read a few seconds after the ledger closes.
  $effect(() => {
    if (!tab || tab.budget) return;
    const timer = setTimeout(() => void invalidateAll(), 4000);
    return () => clearTimeout(timer);
  });

  function edit() {
    const [first = '', second = '', third = ''] = suggested;
    budget = tab?.left ?? first;
    perTip = tab ? (tab.perTip ?? second) : second;
    perDay = tab ? (tab.perDay ?? third) : third;
    noPerTip = tab !== null && tab.perTip === null;
    noPerDay = tab !== null && tab.perDay === null;
    revoked = null;
    signing.problem = signing.notice = null;
    editing = true;
  }

  const prepare = (body: Record<string, unknown>) => () =>
    post<PreparedTx>(`/api/${target.name}/tabs/prepare`, {
      ...{ currency, wallet: connected!.address },
      ...body,
    });

  async function save(event: SubmitEvent) {
    event.preventDefault();
    const action = tab ? 'change' : 'open';
    const limits = {
      ...{ budget: budget.trim(), days: Number(days) },
      perTip: noPerTip ? null : perTip.trim(),
      perDay: noPerDay ? null : perDay.trim(),
    };
    await signing.run(async () => {
      await signing.send(options, connected!, target, prepare({ action, ...limits }));
      signing.doing = 'Confirmed. Reading your limits from the contract';
      editing = false;
      await invalidateAll();
    });
  }

  async function revoke() {
    asking = false;
    await signing.run(async () => {
      const { owner } = tab!;
      await signing.send(options, connected!, target, prepare({ action: 'close' }));
      revoked = shortAddress(owner);
      editing = false;
      await invalidateAll();
    });
  }
</script>

<section class={['section', { closed: !tab && !editing }]} aria-labelledby="{id}-name">
  <div class="head">
    <h2 id="{id}-name">{currency}</h2>
    {#if tab}
      <p>Open until about {day(tab.endsAt)}</p>
    {:else if !revoked}
      <p>No open Tab for {currency}</p>
    {/if}
  </div>

  {#if revoked}
    <Status>
      Revoked. Commend can't move {currency} from this wallet ({revoked}).
    </Status>
  {/if}

  {#if tab}
    {#if tab.isCutOff}
      <Status tone="fault">
        The approval behind this Tab was cancelled outside Commend, so nothing can be sent. Sign new
        limits to use it again.
      </Status>
    {/if}
    <div class="figures">
      <div class="board dark">
        <p>Left to spend</p>
        <Digits value={onBoard(tab.left)} />
        <p>{tab.budget ? `of ${tab.budget} ${currency}` : currency}</p>
      </div>
      <dl>
        <div>
          <dt>Per tip</dt>
          <dd><b>{tab.perTip ?? 'No cap'}</b></dd>
        </div>
        <div>
          <dt>Per day</dt>
          <dd>
            <b>{tab.perDay ?? 'No cap'}</b>
            <span>{tab.spentToday} used today{tab.perDay ? ', resets 00:00 UTC' : ''}</span>
          </dd>
        </div>
        <div>
          <dt>From wallet</dt>
          <dd class="mono">{shortAddress(tab.owner)}</dd>
        </div>
      </dl>
    </div>
    {#if !tab.perTip && !tab.perDay}<p>The total budget is now your only limit.</p>{/if}
  {/if}

  {#if editing}
    <form class="stack" onsubmit={save}>
      <div class="limits wide">
        <div class="field">
          <label for="{id}-budget">{tab ? 'Budget from now on' : 'Budget'}, {currency}</label>
          <input id="{id}-budget" class="figure" inputmode="decimal" required bind:value={budget} />
        </div>
        <div class="field">
          <label for="{id}-tip">Per tip</label>
          <input
            id="{id}-tip"
            class="figure"
            inputmode="decimal"
            required
            disabled={noPerTip}
            bind:value={perTip}
          />
          <Switch bind:checked={noPerTip} label="No per-tip cap" />
        </div>
        <div class="field">
          <label for="{id}-day">Per day</label>
          <input
            id="{id}-day"
            class="figure"
            inputmode="decimal"
            required
            disabled={noPerDay}
            bind:value={perDay}
          />
          <Switch bind:checked={noPerDay} label="No daily cap" />
        </div>
        <div class="field">
          <label for="{id}-days">Open for</label>
          <select id="{id}-days" bind:value={days}>
            <option value="7">About 7 days</option>
            <option value="30">About 30 days</option>
            <option value="90">About 90 days</option>
          </select>
        </div>
      </div>
      {#if noPerTip && noPerDay}<p>The total budget is now your only limit.</p>{/if}
      {#if tab}
        <table>
          <thead>
            <tr><td></td><th scope="col">Now</th><th scope="col">New</th></tr>
          </thead>
          <tbody>
            {#each [['Left to spend', tab.left, budget], ['Per tip', tab.perTip ?? 'No cap', next.perTip], ['Per day', tab.perDay ?? 'No cap', next.perDay], ['Open until about', day(tab.endsAt), next.endsAt]] as [name, now, then] (name)}
              <tr class={{ changed: now !== then }}>
                <th scope="row">{name}</th>
                <td>{now}</td>
                <td>{then}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      {/if}
      <p class="small">
        {networkLabel(target.name)}. You sign once, with the wallet that pays.
      </p>
      <div class="row">
        <button
          class="button primary"
          disabled={signing.isBusy || !connected || isWrongWallet}
          aria-busy={signing.isBusy}
        >
          {tab ? 'Sign new limits' : 'Open the Tab'}
        </button>
        <button
          class="button"
          type="button"
          disabled={signing.isBusy}
          onclick={() => (editing = false)}
        >
          Leave it as it is
        </button>
      </div>
    </form>
  {:else}
    <div class="row">
      {#if tab}
        <button class="button" type="button" disabled={signing.isBusy} onclick={edit}>
          Change limits
        </button>
        <button
          class="button danger"
          type="button"
          disabled={signing.isBusy || isWrongWallet}
          onclick={() => (asking = true)}
        >
          Revoke
        </button>
      {:else}
        <button class="button" type="button" disabled={signing.isBusy} onclick={edit}>
          Open a Tab
        </button>
      {/if}
    </div>
  {/if}
  {#if (editing || tab) && !connected}
    <p>Connect the wallet {tab ? 'that owns this Tab' : 'that will pay'} first, at the top.</p>
  {:else if isWrongWallet && tab}
    <p>To change this one, connect the wallet that owns it: {shortAddress(tab.owner)}.</p>
  {/if}
  <Signs {signing} />
</section>

<Dialog bind:open={asking} title="Revoke {currency}">
  <p>
    Stop Commend from sending {currency}? Tips you've already sent, or that are waiting to be
    claimed, won't come back.
  </p>
  <details>
    <summary>Revoking without this website</summary>
    <p class="small">
      With any Stellar tool, call <code>close_tab(owner, token)</code> on our contract, or
      <code>approve(owner, our contract, 0, 0)</code> on the {currency} token.
    </p>
  </details>
  <div class="row">
    <button class="button danger" type="button" onclick={revoke}>Revoke {currency}</button>
    <button class="button" type="button" onclick={() => (asking = false)}>Keep it</button>
  </div>
</Dialog>

<style>
  section {
    display: grid;
    gap: 20px;
  }
  section > .row,
  section > :global(.status) {
    justify-self: start;
  }
  .head {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: baseline;
    gap: 4px 16px;
  }
  h2 {
    font-size: 44px;
  }
  /* Nothing to show yet, so a currency takes one line. */
  .closed {
    padding-block: 16px;
  }
  .figures {
    display: grid;
    gap: 20px;
  }
  .board {
    display: grid;
    gap: 8px;
    padding: 16px;
    background: var(--board);
    color: #fff;
  }
  dl {
    align-self: stretch;
  }
  dl div {
    display: grid;
    grid-template-columns: 104px 1fr;
    align-items: baseline;
    gap: 12px;
    padding: 10px 0;
    border-bottom: 1px solid var(--line);
  }
  dl div:first-child {
    border-top: 1px solid var(--line);
  }
  dd {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 0 16px;
  }
  dd span {
    font-size: 14px;
  }
  dd b {
    font: 700 28px/1 var(--condensed);
  }
  .limits {
    display: grid;
    gap: 16px;
  }
  table {
    border-collapse: collapse;
    width: 100%;
    max-width: 560px;
  }
  th {
    font-weight: 400;
    text-align: left;
  }
  thead th {
    font-weight: 600;
  }
  thead th,
  td {
    text-align: right;
  }
  th,
  td {
    padding: 8px 0 8px 16px;
    border-bottom: 1px solid var(--line);
    white-space: nowrap;
  }
  th:first-child {
    padding-left: 0;
  }
  .changed td:last-child {
    font-weight: 700;
    text-decoration: underline;
    text-underline-offset: 4px;
  }
  summary {
    cursor: pointer;
  }
  @media (min-width: 768px) {
    .closed {
      grid-template-columns: 1fr auto;
      align-items: center;
    }
    .closed .head {
      display: grid;
      grid-template-columns: 120px 1fr;
      gap: 32px;
    }
    .closed > :global(.status) {
      grid-column: 1 / -1;
    }
    .figures {
      grid-template-columns: auto 1fr;
      gap: 32px;
      align-items: center;
    }
    .board {
      min-width: 300px;
      padding: 20px 24px;
    }
    .limits {
      grid-template-columns: repeat(4, 1fr);
    }
  }
</style>
