<script lang="ts">
  import { goto, replaceState } from '$app/navigation';
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import { onMount } from 'svelte';
  import { call, post } from '#lib/api.ts';
  import { networkLabel } from '#lib/format.ts';
  import { Signing, Unconfirmed } from '#lib/signing.svelte.ts';
  import { wallet } from '#lib/wallet.svelte.ts';
  import Avatar from '#lib/ui/Avatar.svelte';
  import Signs from '#lib/ui/Signs.svelte';
  import Slip from '#lib/ui/Slip.svelte';
  import Status from '#lib/ui/Status.svelte';
  import Switch from '#lib/ui/Switch.svelte';
  import WalletButton from '#lib/ui/WalletButton.svelte';

  let { data } = $props();
  const { network } = $derived(data);
  interface Found {
    thread: string;
    currency: string;
    people: { login: string; reason: string }[];
  }

  let link = $state('');
  let found = $state<Found | null>(null);
  let isLooking = $state(false);
  let threadProblem = $state<string | null>(null);
  let receiver = $state('');
  let amount = $state('');
  // svelte-ignore state_referenced_locally
  let currency = $state(data.currencies[0] ?? 'XLM');
  let note = $state('');
  // A guest has no name to show.
  // svelte-ignore state_referenced_locally
  let hidden = $state(!data.user);
  /** Null until someone chooses. A wallet's address stands beside its tip on the ledger, so a hidden
   * name starts with the QR code. */
  let chosen = $state<'wallet' | 'qr' | null>(null);
  const method = $derived(data.isQrOn ? (chosen ?? (hidden ? 'qr' : 'wallet')) : 'wallet');
  let refund = $state('');
  const signing = new Signing();

  const presets = $derived(currency === 'XLM' ? ['5', '10', '25'] : ['2', '5', '10']);
  const reason = $derived(found?.people.find(({ login }) => login === receiver)?.reason);
  const isReady = $derived(
    Boolean(receiver && amount.trim() && (method === 'qr' || wallet.current)),
  );

  /** The same lines as on the receipt. */
  const draft = $derived([
    ['From', hidden ? 'Anonymous' : data.user ? `@${data.user.login}` : 'A guest'],
    ['To', receiver && `@${receiver}`],
    ['For', reason],
    ['Note', note],
  ]);

  onMount(() => {
    const given = page.url.searchParams.get('thread');
    if (given) {
      link = given;
      void look(page.url.searchParams.get('to') ?? '');
    }
  });

  async function look(wanted = '') {
    isLooking = true;
    threadProblem = null;
    found = null;
    receiver = '';
    try {
      const query = encodeURIComponent(link.trim());
      found = await call<Found>('GET', `/api/${network}/thread?url=${query}`);
      if (data.currencies.includes(found.currency)) currency = found.currency;
      const match = found.people.find(({ login }) => login === wanted);
      receiver = match?.login ?? (found.people.length === 1 ? found.people[0]!.login : '');
      const address = `${resolve('/[network=network]/tip', { network })}?thread=${query}`;
      // eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved above
      await replaceState(address, {});
    } catch (error) {
      threadProblem = (error as Error).message;
    } finally {
      isLooking = false;
    }
  }

  async function send(event: SubmitEvent) {
    event.preventDefault();
    const ask = <T,>(payment: { pay: string; wallet?: string; refund?: string | null }) =>
      post<T>(`/api/${network}/tips`, {
        ...{ thread: link.trim(), receiver, amount: amount.trim(), currency },
        ...{ note: note.trim() || null, hidden, ...payment },
      });
    await signing.run(async () => {
      let tipId = '';
      if (method === 'qr') {
        ({ tipId } = await ask<{ tipId: string }>({ pay: 'qr', refund: refund.trim() || null }));
      } else {
        const from = wallet.current!;
        const prepare = async () => {
          const payment = { pay: 'wallet', wallet: from.address };
          const prepared = await ask<{ tipId: string; envelope: string }>(payment);
          tipId = prepared.tipId;
          return prepared;
        };
        try {
          await signing.send(data.wallets, from, data.target, prepare);
        } catch (error) {
          // Its receipt follows it from here. Staying would invite a second payment.
          if (!(error instanceof Unconfirmed)) throw error;
        }
      }
      await goto(resolve('/[network=network]/tip/[id]', { network, id: tipId }));
    });
  }
</script>

<svelte:head><title>Tip someone</title></svelte:head>

<div class="halves">
  <form class="steps" onsubmit={send}>
    <h1 class="section">Tip someone</h1>
    <section>
      <h2><span>1</span> Which thread?</h2>
      <div class="field">
        <label for="thread">A GitHub issue or pull request link</label>
        <div class="with-button">
          <input
            id="thread"
            type="url"
            bind:value={link}
            placeholder="https://github.com/owner/repo/pull/42"
            aria-invalid={threadProblem !== null}
            onkeydown={(event) => {
              if (event.key !== 'Enter') return;
              event.preventDefault();
              void look();
            }}
          />
          <button
            class="button"
            type="button"
            disabled={!link.trim() || isLooking}
            aria-busy={isLooking}
            onclick={() => look()}
          >
            {isLooking ? 'Looking' : 'Find people'}
          </button>
        </div>
      </div>
      {#if threadProblem}<Status tone="fault">{threadProblem}</Status>{/if}
      {#if data.isDemo && !found && !threadProblem}
        <button
          class="link"
          type="button"
          onclick={() => {
            link = 'https://github.com/mina/centre-court/pull/42';
            void look();
          }}
        >
          Use the sample pull request
        </button>
      {/if}
    </section>

    <section>
      <h2><span>2</span> Who?</h2>
      {#if !found}
        <p>The people who worked on it appear here.</p>
      {:else if found.people.length === 0}
        <Status tone="fault">
          No one on this thread can be tipped yet. Bots and accounts under 30 days old don't count.
        </Status>
      {:else}
        <fieldset>
          <legend class="unseen">Who gets the tip</legend>
          {#each found.people as { login, reason: why } (login)}
            <label>
              <input type="radio" name="receiver" value={login} bind:group={receiver} />
              <Avatar {login} />
              <b>{login}</b>
              <span>{why}</span>
            </label>
          {/each}
        </fieldset>
      {/if}
    </section>

    <section>
      <h2><span>3</span> How much?</h2>
      <div class="money">
        <div class="field">
          <label for="amount">Amount</label>
          <input id="amount" class="figure" inputmode="decimal" bind:value={amount} />
        </div>
        <div class="field">
          <label for="currency">Currency</label>
          <select id="currency" bind:value={currency}>
            {#each data.currencies as code (code)}<option>{code}</option>{/each}
          </select>
        </div>
      </div>
      <div class="row">
        {#each presets as preset (preset)}
          <button class="link" type="button" onclick={() => (amount = preset)}>
            {preset}
            {currency}
          </button>
        {/each}
      </div>
      <div class="field">
        <label for="note">Note, if you like. Public, up to 120 characters</label>
        <input id="note" maxlength="120" bind:value={note} />
      </div>
      <Switch bind:checked={hidden} label="Hide my name" />
      {#if hidden}
        <p>
          Your name is hidden. Stellar is a public ledger, so your wallet address may still be
          traced.
        </p>
      {/if}
    </section>

    <section>
      <h2><span>4</span> How will you pay?</h2>
      <fieldset>
        <legend class="unseen">How to pay</legend>
        <label>
          <input
            type="radio"
            name="method"
            value="wallet"
            checked={method === 'wallet'}
            onchange={() => (chosen = 'wallet')}
          />
          <b>Connected wallet</b>
          <span>One signature in this browser</span>
        </label>
        {#if data.isQrOn}
          <label>
            <input
              type="radio"
              name="method"
              value="qr"
              checked={method === 'qr'}
              onchange={() => (chosen = 'qr')}
            />
            <b>QR code</b>
            <span>From any wallet, such as one on your phone</span>
          </label>
        {/if}
      </fieldset>
      {#if method === 'wallet'}
        <WalletButton options={data.wallets} primary={false} />
        {#if hidden}
          <p>
            Your wallet's address will stand beside this tip on the public ledger.
            {#if data.isQrOn}A QR code keeps the two apart.{/if}
          </p>
        {/if}
        <p class="small">
          {networkLabel(network)}. No Tab needed. If nobody claims it in 30 days, it comes back to
          this wallet.
        </p>
      {:else}
        <div class="field">
          <label for="refund">
            Where should we return this if {receiver ? `@${receiver}` : 'nobody'}
            {receiver ? 'never claims it' : 'claims it'}?
          </label>
          <input
            id="refund"
            class="mono"
            bind:value={refund}
            placeholder="G…"
            autocomplete="off"
            spellcheck="false"
            aria-describedby="refund-help"
          />
          <p id="refund-help" class="small">
            Use your own wallet, not an exchange address. If you skip this, the tip stays available
            to them with no refund.
          </p>
          {#if hidden}
            <p>
              This address will be public beside the tip. Leave it empty if it could lead to you.
            </p>
          {/if}
        </div>
        {#if hidden}
          <p>
            Your payment to Commend and our tip to {receiver ? `@${receiver}` : 'them'} are two separate
            payments on the ledger. The same amount at the same time can still connect them.
            <a href="{resolve('/security')}#what-is-public" target="_blank">What is public</a>
          </p>
        {/if}
        <p class="small">
          {networkLabel(network)}. For the seconds before we send it on, Commend's own account holds
          your payment.
        </p>
      {/if}
      <button
        class="button primary"
        disabled={!isReady || signing.isBusy}
        aria-busy={signing.isBusy}
      >
        {#if method === 'qr'}
          Show the QR code
        {:else}
          {amount.trim() && receiver
            ? `Send ${amount.trim()} ${currency}${network === 'mainnet' ? ' of real money' : ''}`
            : 'Send the tip'}
        {/if}
      </button>
      <Signs {signing} />
    </section>
  </form>

  <div class="section draft" aria-hidden="true">
    <div>
      <Slip>
        <p class="draft-figure">{amount.trim()} <span>{currency}</span></p>
        <dl>
          {#each draft as [name, text] (name)}
            <div>
              <dt>{name}</dt>
              <dd>{text}</dd>
            </div>
          {/each}
        </dl>
      </Slip>
      <p class="small">
        The slip you're writing. It counts once you {method === 'qr' ? 'pay' : 'sign'}.
      </p>
    </div>
  </div>
</div>

<style>
  h1 {
    padding-bottom: 0;
  }
  section {
    display: grid;
    gap: 16px;
    justify-items: start;
    padding: 24px var(--pad);
  }
  section + section {
    border-top: 1px solid var(--line);
  }
  section > .field {
    justify-self: stretch;
  }
  h2 {
    display: flex;
    gap: 14px;
    align-items: baseline;
  }
  h2 span {
    font-size: 44px;
    min-width: 22px;
  }
  .with-button {
    display: grid;
    gap: 12px;
  }
  fieldset {
    margin: 0;
    padding: 0;
    border: 0;
    justify-self: stretch;
  }
  fieldset label {
    display: grid;
    grid-template-columns: auto auto 1fr;
    gap: 0 12px;
    align-items: center;
    padding: 10px 4px;
    border-top: 1px solid var(--line);
    cursor: pointer;
  }
  fieldset label:hover {
    background: rgb(15 15 15 / 10%);
  }
  fieldset span {
    grid-column: 3;
  }
  fieldset input + b,
  fieldset input + b + span {
    grid-column: 2 / -1;
  }
  fieldset b {
    font: 700 28px/1 var(--condensed);
  }
  input[type='radio'] {
    appearance: none;
    width: 22px;
    height: 22px;
    margin: 0;
    border: 2px solid var(--line);
    border-radius: 50%;
  }
  input[type='radio']:checked {
    background: var(--line);
    box-shadow: inset 0 0 0 4px var(--ground);
  }
  .money {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 12px;
    justify-self: stretch;
    max-width: 420px;
  }
  .money select {
    min-height: 54px;
  }
  .draft {
    display: none;
  }
  @media (min-width: 768px) {
    section {
      padding-block: 32px;
    }
    .with-button {
      grid-template-columns: 1fr auto;
    }
    fieldset label {
      grid-template-columns: auto auto 1fr auto;
    }
    fieldset span {
      grid-column: 4;
    }
  }
  @media (min-width: 1024px) {
    .draft {
      display: block;
    }
    .draft > div {
      position: sticky;
      top: 32px;
      display: grid;
      gap: 16px;
    }
  }
  .draft-figure {
    font: 800 72px/0.95 var(--condensed);
    padding-bottom: 8px;
    border-bottom: 3px solid var(--ink);
    overflow-wrap: anywhere;
  }
  .draft-figure span {
    font-size: 44px;
  }
  .draft dl div {
    display: grid;
    grid-template-columns: 56px 1fr;
    gap: 12px;
    padding: 8px 0;
    border-bottom: 1px solid #c9cfcb;
  }
  .draft dt {
    color: var(--ink-soft);
  }
  .draft dd {
    min-width: 0;
    overflow-wrap: anywhere;
  }
</style>
