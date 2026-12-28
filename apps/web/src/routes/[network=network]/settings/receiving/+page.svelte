<script lang="ts">
  import { invalidateAll } from '$app/navigation';
  import { onDestroy } from 'svelte';
  import { post } from '#lib/api.ts';
  import { dayAndTime, networkLabel, shortAddress } from '#lib/format.ts';
  import { Signing, type PreparedTx } from '#lib/signing.svelte.ts';
  import { checkNetwork, signMessage, wallet, type Connected } from '#lib/wallet.svelte.ts';
  import CopyButton from '#lib/ui/CopyButton.svelte';
  import Signs from '#lib/ui/Signs.svelte';
  import Status from '#lib/ui/Status.svelte';
  import TipSlip from '#lib/ui/TipSlip.svelte';
  import WalletButton from '#lib/ui/WalletButton.svelte';

  let { data } = $props();
  const { network, target, wallets } = $derived(data);
  const receiving = $derived(data.receiving);
  const signing = new Signing();
  type Step = PreparedTx & { step: string };
  type Proof = { step: 'proof'; auth: string[]; until: number; message: string };

  let success = $state<string | null>(null);
  /** New, and being set up for free. */
  let isSettingUp = $state(false);
  let switching = $state(false);
  let newWallet = $state<Connected | null>(null);
  /** The new wallet's agreement to the switch. */
  let proof = $state<{ auth: string[]; until: number; signature: string } | null>(null);

  const waiting = $derived(receiving?.waiting ?? []);
  const canTake = (currency: string) => receiving?.accepts?.[currency] ?? false;
  const claimable = $derived(waiting.filter(({ currency }) => canTake(currency)));
  const missing = $derived(data.currencies.filter((code) => receiving?.accepts?.[code] === false));

  const prepare =
    (from: string, body: Record<string, unknown>) =>
    <T = Step,>() =>
      post<T>(`/api/${network}/wallet/prepare`, { wallet: from, ...body });
  const tips = (count: number) => (count === 1 ? '1 tip is on its' : `${count} tips are on their`);

  /** The worker pays claims. Look every other second until they have left the list. */
  let timer: ReturnType<typeof setTimeout> | undefined;
  let isPaying = $state(false);
  function watchClaims(looks = 40) {
    const before = claimable.length;
    isPaying = before > 0 && looks > 0;
    if (!isPaying) return;
    timer = setTimeout(async () => {
      await invalidateAll();
      watchClaims(looks - 1);
    }, 2000);
  }
  onDestroy(() => clearTimeout(timer));

  async function finish(count: number, words: string) {
    success = count > 0 ? `${words} ${tips(count)} way to your wallet.` : words;
    await invalidateAll();
    watchClaims();
  }

  async function link(connected: Connected) {
    success = null;
    const count = waiting.length;
    await signing.run(async () => {
      const ask = prepare(connected.address, { action: 'link' });
      const first = await ask();
      isSettingUp = first.step === 'sponsor';
      await signing.send(wallets, connected, target, async () => first);
      if (isSettingUp) {
        signing.doing = 'The wallet is ready. Now link it to your GitHub account';
        await signing.send(wallets, connected, target, () => ask());
      }
      await finish(count, 'Linked.');
    });
    isSettingUp = false;
  }

  async function act(body: Record<string, unknown>, connected: Connected, words: string) {
    success = null;
    await signing.run(async () => {
      await signing.send(wallets, connected, target, prepare(connected.address, body));
      stopSwitching();
      await finish(0, words);
    });
  }

  /** The new wallet signs first, while it is the active one: most wallets sign only with that. */
  async function prove() {
    const chosen = newWallet!;
    success = null;
    await signing.run(async () => {
      const body = { action: 'change', newWallet: chosen.address };
      const { message, auth, until } = await prepare(receiving!.wallet!, body)<Proof>();
      await checkNetwork(wallets, chosen, target);
      signing.doing = `Waiting for the new wallet, ${shortAddress(chosen.address)}`;
      const signature = await signMessage(wallets, chosen, target, message);
      proof = { auth, until, signature };
    });
  }
  async function switchNow(old: Connected) {
    const chosen = newWallet!;
    await signing.run(async () => {
      if (old.address !== receiving!.wallet) {
        throw new Error(
          "That isn't the wallet you have now. Make it the active one, then try again.",
        );
      }
      const body = { action: 'change', newWallet: chosen.address, proof };
      await signing.send(wallets, old, target, prepare(old.address, body));
      wallet.use(chosen);
      stopSwitching();
      await finish(waiting.length, 'Switched to your new wallet.');
    });
  }
  function stopSwitching() {
    switching = false;
    newWallet = proof = null;
  }

  async function claim() {
    success = null;
    await signing.run(async () => {
      const count = claimable.length;
      await post(`/api/${network}/claims`, {});
      await finish(count, 'Asked for.');
    });
  }
</script>

<svelte:head><title>Receiving</title></svelte:head>

{#if !receiving}
  <div class="section stack">
    <h1>Receiving</h1>
    <Status tone="fault">
      Stellar didn't answer, so we can't show your wallet. Tips that wait for you are safe in the
      contract.
    </Status>
    <button class="button" type="button" onclick={() => invalidateAll()}>Try again</button>
  </div>
{:else}
  <div class="section stack">
    <h1>Receiving</h1>
    {#if waiting.length > 0}
      <p class="lead">
        {waiting.length === 1 ? '1 tip is' : `${waiting.length} tips are`} waiting for you.
        {#if !receiving.wallet}Connect a wallet to receive {waiting.length === 1
            ? 'it'
            : 'them'}.{/if}
      </p>
      <ul class="tips wide">
        {#each waiting as tip (tip.id)}<li><TipSlip {tip} {network} /></li>{/each}
      </ul>
    {:else if !receiving.wallet}
      <p class="lead">Connect a wallet to receive tips. Later ones then arrive at once.</p>
    {:else}
      <p class="lead">Nothing is waiting. New tips go straight to your wallet.</p>
    {/if}

    {#if !receiving.wallet}
      <WalletButton options={wallets} />
      {#if wallet.current}
        <button
          class="button primary"
          type="button"
          disabled={signing.isBusy}
          aria-busy={signing.isBusy}
          onclick={() => link(wallet.current!)}
        >
          Link this wallet
        </button>
        <p class="small">{networkLabel(network)}. Commend pays the network fee.</p>
      {/if}
      {#if isSettingUp}
        <p><b>This wallet is new, so we'll set it up for free. You'll sign twice.</b></p>
      {/if}
    {:else if claimable.length > 0 && !receiving.relink}
      <button
        class="button primary"
        type="button"
        disabled={signing.isBusy || isPaying}
        aria-busy={isPaying}
        onclick={claim}
      >
        {isPaying
          ? 'Paying'
          : claimable.length === 1
            ? 'Claim it'
            : `Claim all ${claimable.length}`}
      </button>
    {/if}
    {#if success}<Status>{success}</Status>{/if}
    <Signs {signing} />
  </div>

  {#if receiving.relink}
    <div class="section stack">
      <h2>A switch is waiting</h2>
      <p class="prose">
        Payments are paused. From {dayAndTime(receiving.relink.readyAt)} on, you can finish switching
        to <span class="mono">{shortAddress(receiving.relink.address)}</span>. If you didn't ask for
        this, cancel it with your current wallet.
      </p>
      <WalletButton options={wallets} />
      {#if wallet.current}
        <div class="row">
          <button
            class="button primary"
            type="button"
            disabled={signing.isBusy || new Date(receiving.relink.readyAt) > new Date()}
            onclick={() =>
              act({ action: 'finish' }, wallet.current!, 'Switched to your new wallet.')}
          >
            Finish switching
          </button>
          <button
            class="button"
            type="button"
            disabled={signing.isBusy || wallet.current.address !== receiving.wallet}
            onclick={() =>
              act({ action: 'cancel' }, wallet.current!, 'Cancelled. Your wallet stays the same.')}
          >
            Cancel the switch
          </button>
        </div>
      {/if}
    </div>
  {/if}

  {#if receiving.wallet}
    <div class="section stack">
      <h2>Your wallet</h2>
      <p class="mono">
        {receiving.wallet}
        <CopyButton text={receiving.wallet} what="wallet address" />
      </p>
      <dl class="wide">
        {#each data.currencies as code (code)}
          <div>
            <dt>{code}</dt>
            <dd>
              {#if canTake(code)}
                Accepted
              {:else if receiving.accepts === null}
                The account doesn't exist
              {:else}
                <span>Not accepted yet, so tips in {code} wait</span>
              {/if}
            </dd>
          </div>
        {/each}
      </dl>
      {#if missing.length > 0}
        {#if wallet.current?.address === receiving.wallet}
          <div class="row">
            {#each missing as currency (currency)}
              <button
                class="button"
                type="button"
                disabled={signing.isBusy}
                onclick={() =>
                  act({ action: 'trustline', currency }, wallet.current!, `${currency} added.`)}
              >
                Add {currency}
              </button>
            {/each}
          </div>
          <p class="small">
            Each currency sets aside 0.5 XLM of your own in the wallet. You get it back when you
            remove the currency.
          </p>
        {:else}
          <WalletButton options={wallets} label="Connect it to add a currency" primary={false} />
        {/if}
      {/if}
    </div>

    {#if !receiving.relink}
      <div class="section stack">
        <h2>Change wallet</h2>
        <p class="prose">
          Sign with your old wallet to switch now. If you've lost it, switching takes 48 hours and
          payments pause until then.
        </p>
        {#if !switching}
          <button class="button" type="button" onclick={() => (switching = true)}>
            Change wallet
          </button>
        {:else if !newWallet}
          <p>First, make the new account active in your wallet.</p>
          <div class="row">
            <WalletButton
              options={wallets}
              label="Connect the new wallet"
              onpick={(picked) => (newWallet = picked)}
            />
            <button class="button" type="button" onclick={stopSwitching}> Keep the old one </button>
          </div>
        {:else if newWallet.address === receiving.wallet}
          <Status tone="fault">
            That's the wallet you have already. Choose a different account.
          </Status>
          <button class="button" type="button" onclick={() => (newWallet = null)}>
            Choose again
          </button>
        {:else}
          <p>New wallet: <span class="mono">{shortAddress(newWallet.address)}</span></p>
          {#if proof}
            <p>The new wallet agreed. Now make your old account active, and sign with it.</p>
            <div class="row">
              <WalletButton options={wallets} label="Sign with the old wallet" onpick={switchNow} />
              <button
                class="button"
                type="button"
                disabled={signing.isBusy}
                onclick={stopSwitching}
              >
                Keep the old one
              </button>
            </div>
          {:else}
            <div class="row">
              <button
                class="button primary"
                type="button"
                disabled={signing.isBusy}
                onclick={prove}
              >
                Switch now
              </button>
              <button
                class="button"
                type="button"
                disabled={signing.isBusy}
                onclick={() =>
                  act(
                    { action: 'request' },
                    newWallet!,
                    'Asked for. You can finish the switch in 48 hours.',
                  )}
              >
                I've lost the old one
              </button>
            </div>
            <p class="small">To switch now you sign with the new wallet, then with the old one.</p>
          {/if}
        {/if}
      </div>
    {/if}
  {/if}
{/if}

<style>
  .tips {
    display: grid;
    gap: 16px;
    grid-template-columns: repeat(auto-fill, minmax(min(280px, 100%), 1fr));
  }
  dl div {
    display: flex;
    gap: 16px;
    padding: 10px 0;
    border-top: 1px solid var(--line);
  }
  dt {
    width: 72px;
    font: 700 20px/1.2 var(--condensed);
  }
</style>
