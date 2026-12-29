<script lang="ts">
  import { invalidateAll } from '$app/navigation';
  import { resolve } from '$app/paths';
  import { untrack } from 'svelte';
  import { post } from '#lib/api.ts';
  import { day, dayAndTime, networkLabel } from '#lib/format.ts';
  import { isSettled, sender, stateWord } from '#lib/tips.ts';
  import { explain } from '#lib/wording.ts';
  import CopyButton from '#lib/ui/CopyButton.svelte';
  import Slip from '#lib/ui/Slip.svelte';
  import Status from '#lib/ui/Status.svelte';
  import Payment from './Payment.svelte';

  let { data } = $props();
  const { network, receipt } = $derived(data);
  const tip = $derived(receipt.tip);
  const others = $derived(receipt.team.filter(({ id }) => id !== tip.id));
  /** The contract's word goes before ours. */
  const status = $derived(
    receipt.isBehind && receipt.onChain
      ? ({ Held: 'held', Paid: 'paid', Refunded: 'refunded' } as const)[receipt.onChain.status]
      : tip.state,
  );
  const isWaiting = $derived(!isSettled(tip.state));
  /** Someone still has to pay this one. Even after an hour, the payment counts. */
  const isUnpaid = $derived(receipt.payment !== null);
  let isClaiming = $state(false);
  let problem = $state<string | null>(null);

  // Live until nothing more can happen by itself, and again while a claim is being paid.
  $effect(() => {
    if (!isWaiting && !isClaiming && !isUnpaid) return;
    const stream = new EventSource(`/api/${network}/tips/${tip.id}/stream`);
    stream.onmessage = ({ data: stamp }) => {
      if (stamp === untrack(() => receipt.stamp)) return;
      isClaiming = false;
      void invalidateAll();
    };
    return () => stream.close();
  });

  async function claim() {
    problem = null;
    isClaiming = true;
    try {
      await post(`/api/${network}/claims`, {});
    } catch (error) {
      isClaiming = false;
      problem = (error as Error).message;
    }
  }

  /** Adding a wallet happens in another tab, and it can claim this tip. */
  function refresh() {
    if (!document.hidden && tip.state === 'held') void invalidateAll();
  }
</script>

<svelte:document onvisibilitychange={refresh} />
<svelte:head>
  <title>{tip.amount} {tip.currency} to @{tip.to}</title>
</svelte:head>

{#if receipt.payment && data.codes}
  <Payment payment={receipt.payment} codes={data.codes} {tip} {network} />
{:else}
  <div class="halves">
    <div class="section slip">
      <Slip>
        <div class="top">
          <h1>{tip.amount} <span>{tip.currency}</span></h1>
          <p>{stateWord(status)}</p>
        </div>
        <dl>
          <div>
            <dt>From</dt>
            <dd>{sender(tip)}</dd>
          </div>
          <div>
            <dt>To</dt>
            <dd>@{tip.to}</dd>
          </div>
          <div>
            <dt>For</dt>
            <dd>{tip.reason ?? 'Not said'}</dd>
          </div>
          {#if tip.note}<div>
              <dt>Note</dt>
              <dd>{tip.note}</dd>
            </div>{/if}
          {#if tip.thread}
            <div>
              <dt>Thread</dt>
              <dd>
                {#if data.isDemo}
                  <a
                    href={resolve('/[network=network]/practice', { network })}
                    target="_blank"
                    rel="noopener"
                  >
                    {tip.thread.label}
                  </a>
                {:else}
                  <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- on GitHub -->
                  <a href={tip.thread.url} target="_blank" rel="noopener">{tip.thread.label}</a>
                {/if}
              </dd>
            </div>
          {/if}
          <div>
            <dt>Sent</dt>
            <dd>{dayAndTime(tip.at)}</dd>
          </div>
          {#if tip.usd}<div>
              <dt>Worth then</dt>
              <dd>${tip.usd}</dd>
            </div>{/if}
          <div>
            <dt>Network</dt>
            <dd>{networkLabel(network)}</dd>
          </div>
        </dl>

        {#if status === 'held'}
          <div class="stack after">
            <p>
              <b>{data.isMine ? 'Waiting for you' : `Waiting for @${tip.to} to add a wallet`}.</b>
              {#if receipt.onChain?.hasRefund === false}
                It has no end date, because the sender left no address to return it to.
              {:else if tip.expiresAt}
                After {day(tip.expiresAt)} it goes back to the sender.
              {/if}
            </p>
            {#if data.isMine && data.hasWallet}
              <button
                class="button primary"
                type="button"
                disabled={isClaiming}
                aria-busy={isClaiming}
                onclick={claim}
              >
                {isClaiming ? 'Paying' : 'Claim it'}
              </button>
            {:else if data.isMine}
              <a
                class="button primary"
                href={resolve('/[network=network]/settings/receiving', { network })}
                target="_blank"
                rel="noopener"
              >
                Add a wallet to claim it
              </a>
            {:else if !data.user}
              <!-- eslint-disable svelte/no-navigation-without-resolve -- a server redirect -->
              <a
                class="button"
                data-sveltekit-reload
                href="{resolve('/auth/github')}?to=/{network}/tip/{tip.id}"
              >
                I'm @{tip.to}
              </a>
              <!-- eslint-enable svelte/no-navigation-without-resolve -->
            {/if}
          </div>
        {:else if tip.problem && !isWaiting}
          <div class="after">
            <Status tone="fault">{explain(tip.problem)}</Status>
          </div>
        {/if}
        {#if problem}<Status tone="fault">{problem}</Status>{/if}
      </Slip>
    </div>

    <div class="section stack checks">
      {#if isWaiting && tip.problem}
        <Status tone="fault">
          Your payment arrived, but the contract won't take it yet. We keep trying, and this page
          updates by itself.
        </Status>
      {:else if isWaiting}
        <Status tone="working">
          {tip.isQr ? 'Payment seen, sending it on' : 'On its way. This page updates by itself'}
        </Status>
      {:else if receipt.onChain === undefined}
        <Status tone="fault">Stellar didn't answer, so this wasn't checked just now.</Status>
        <button class="button" type="button" onclick={() => invalidateAll()}>Check again</button>
      {:else if receipt.onChain}
        {#if tip.isQr && status !== 'refunded'}
          <Status>
            <b>
              {status === 'held' ? 'Held' : 'Paid'}
              {status === 'held' ? 'for' : 'to'} @{tip.to}
            </b>
          </Status>
        {/if}
        <Status>Checked against the contract just now</Status>
        {#if receipt.isBehind}<p>Our records are catching up.</p>{/if}
        <p class="says">
          <b>{receipt.onChain.status}</b>
          {receipt.onChain.amount}
          {tip.currency}
        </p>
      {:else}
        <p>The contract has no such tip, so no money moved.</p>
      {/if}
      <dl class="wide">
        {#if tip.txHash && receipt.onChain}
          <div>
            <dt>Transaction <CopyButton text={tip.txHash} what="transaction hash" /></dt>
            <dd class="mono">{tip.txHash}</dd>
          </div>
        {/if}
        {#if receipt.chainTipId}
          <div>
            <dt>Tip ID <CopyButton text={receipt.chainTipId} what="tip ID" /></dt>
            <dd class="mono">{receipt.chainTipId}</dd>
          </div>
        {/if}
        <div>
          <dt>Contract <CopyButton text={receipt.contractId} what="contract ID" /></dt>
          <dd class="mono">{receipt.contractId}</dd>
        </div>
      </dl>
      <!-- eslint-disable svelte/no-navigation-without-resolve -- a public explorer -->
      {#if data.links.tx && receipt.onChain}
        <a class="button" href={data.links.tx} target="_blank" rel="noreferrer">
          See it on Stellar
        </a>
      {:else}
        <a class="button" href={data.links.contract} target="_blank" rel="noreferrer">
          See the contract
        </a>
      {/if}
      <!-- eslint-enable svelte/no-navigation-without-resolve -->
    </div>
  </div>
{/if}

{#if others.length > 0}
  <section class="section stack">
    <h2>Shared with</h2>
    <ul class="team wide">
      {#each others as other (other.id)}
        <li>
          <a href={resolve('/[network=network]/tip/[id]', { network, id: other.id })}>
            @{other.to}
          </a>
          <span>{other.amount} {other.currency}</span>
          <span>{stateWord(other.state)}</span>
        </li>
      {/each}
    </ul>
  </section>
{/if}

<style>
  .slip {
    padding-block: 32px;
  }
  .top {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: baseline;
    gap: 0 16px;
    padding-bottom: 12px;
    border-bottom: 3px solid var(--ink);
  }
  h1 {
    font-size: 72px;
    line-height: 0.95;
  }
  h1 span {
    font-size: 44px;
  }
  .top p {
    font: 700 28px/1 var(--condensed);
  }
  .slip dl div {
    display: grid;
    grid-template-columns: 96px 1fr;
    gap: 12px;
    padding: 9px 0;
    border-bottom: 1px solid #c9cfcb;
  }
  .slip dt {
    color: var(--ink-soft);
  }
  .slip dd {
    overflow-wrap: anywhere;
  }
  .after {
    padding-top: 16px;
  }
  .says {
    font: 700 28px/1.1 var(--condensed);
  }
  .checks dl {
    display: grid;
    gap: 14px;
  }
  .checks dt {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    border-top: 1px solid var(--line);
    padding-top: 8px;
  }
  .team li {
    display: grid;
    grid-template-columns: 1fr auto 90px;
    gap: 16px;
    padding: 10px 0;
    border-top: 1px solid var(--line);
  }
  .team span {
    text-align: right;
  }
  @media (min-width: 1024px) {
    .slip {
      padding: 48px 12%;
    }
  }
</style>
