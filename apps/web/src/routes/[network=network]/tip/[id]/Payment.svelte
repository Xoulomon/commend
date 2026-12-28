<script lang="ts">
  import { dayAndTime, networkLabel } from '#lib/format.ts';
  import { sender } from '#lib/tips.ts';
  import type { PaymentView } from '#lib/server/payment.ts';
  import type { TipView } from '#lib/server/views.ts';
  import CopyButton from '#lib/ui/CopyButton.svelte';
  import Slip from '#lib/ui/Slip.svelte';
  import Status from '#lib/ui/Status.svelte';

  /** A tip that someone still has to pay: the code, and the same things to copy by hand. */
  let {
    payment,
    codes,
    tip,
    network,
  }: {
    payment: PaymentView;
    codes: Record<'link' | 'address', { size: number; path: string }>;
    tip: TipView;
    network: string;
  } = $props();
  const isLate = $derived(tip.state === 'cancelled');
  /** Some wallets, Varial's phone app among them, read only addresses. */
  let isPlain = $state(false);
  const qr = $derived(isPlain ? codes.address : codes.link);
</script>

<div class="halves">
  <div class="section slip">
    <Slip>
      <div class="top">
        <h1>{tip.amount} <span>{tip.currency}</span></h1>
        <p>to @{tip.to}</p>
      </div>
      {#if isLate}
        <div class="late">
          <h2>This code has expired</h2>
          <p>
            No payment arrived within 60 minutes. If you sent one with this memo, it still counts,
            and this page will show it.
          </p>
        </div>
      {:else}
        <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- opens a wallet -->
        <a class="button primary here" href={payment.link}>Open a wallet on this phone</a>
        <svg
          viewBox="0 0 {qr.size} {qr.size}"
          role="img"
          aria-label={isPlain
            ? 'QR code with the address and memo only'
            : `QR code to pay ${tip.amount} ${tip.currency}`}
          shape-rendering="crispEdges"
        >
          <path d={qr.path} />
        </svg>
        <div class="other" aria-live="polite">
          {#if isPlain}
            <p>
              <b>Enter {tip.amount} {tip.currency} yourself.</b> This code holds the address and the memo,
              but not the amount.
            </p>
          {:else}
            <p>Your wallet can't read this code? Some only read addresses.</p>
          {/if}
          <button class="button" type="button" onclick={() => (isPlain = !isPlain)}>
            {isPlain ? 'Show the full code' : 'Show an address code'}
          </button>
        </div>
      {/if}
      <p class="foot">
        <span>From {sender(tip)}</span>
        <span>{networkLabel(network)}</span>
      </p>
    </Slip>
  </div>

  <div class="section stack">
    {#each payment.strays as { reference, amount, currency } (reference)}
      <Status tone="fault">
        We received {amount}
        {currency}, which can't be sent on. {currency === payment.currency
          ? "It's outside the limits for one tip."
          : `This tip is in ${payment.currency}.`} To ask for help, quote reference {reference}.
      </Status>
    {/each}
    {#if !isLate}
      <Status tone="working">Waiting for your payment</Status>
    {/if}
    <dl class="wide">
      <div>
        <dt>Memo <CopyButton text={payment.memo} what="memo" /></dt>
        <dd class="memo">
          {#each payment.memo.match(/.{1,4}/g) ?? [] as part, index (index)}<span>
              {part}
            </span>{/each}
        </dd>
        <dd>Include the memo. Without it we can't tell who the tip is for.</dd>
      </div>
      <div>
        <dt>Amount <CopyButton text={payment.amount} what="amount" /></dt>
        <dd class="amount">{tip.amount} {payment.currency}</dd>
        {#if payment.issuer}
          <dd class="small">Issued by <span class="mono">{payment.issuer}</span></dd>
        {/if}
      </div>
      <div>
        <dt>Address <CopyButton text={payment.address} what="address" /></dt>
        <dd class="mono">{payment.address}</dd>
      </div>
    </dl>
    {#if !isLate}
      <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- opens a wallet -->
      <a class="button elsewhere" href={payment.link}>Open a wallet on this device</a>
    {/if}
    <div class="stack small">
      {#if !isLate}
        <p>
          Shown until {dayAndTime(payment.shownUntil)}. If you pay later with this memo, it still
          counts.
        </p>
      {/if}
      <p>
        {payment.hasRefund
          ? `If @${tip.to} doesn't claim it in 30 days, it goes to the refund address you gave.`
          : `You left no refund address, so it stays available to @${tip.to}.`}
      </p>
      <p>
        For the seconds before we send it on, Commend's own account holds your payment.
        {#if tip.isHidden}
          Your name is hidden. Stellar is a public ledger, so your wallet address may still be
          traced.
        {/if}
      </p>
    </div>
  </div>
</div>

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
    overflow-wrap: anywhere;
  }
  svg {
    display: block;
    width: 100%;
    max-width: 480px;
    margin-inline: auto;
    fill: var(--ink);
  }
  /* Nobody can scan the screen they are holding. */
  .here {
    display: flex;
    margin-top: 16px;
  }
  .elsewhere {
    display: none;
  }
  @media (min-width: 768px) {
    .here {
      display: none;
    }
    .elsewhere {
      display: inline-flex;
    }
  }
  .late {
    display: grid;
    gap: 8px;
    padding-block: 32px;
  }
  .other {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: 12px 24px;
    padding-bottom: 16px;
  }
  .other p {
    flex: 1 1 220px;
  }
  .foot {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 0 16px;
    padding-top: 9px;
    border-top: 1px solid #c9cfcb;
  }
  dl {
    display: grid;
    gap: 16px;
  }
  dt {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    border-top: 1px solid var(--line);
    padding-top: 8px;
  }
  .memo {
    font: 800 44px/1 var(--condensed);
    white-space: nowrap;
  }
  /* Easier to read in fours, and still one number when it is selected. */
  .memo span + span {
    margin-left: 0.22em;
  }
  .amount {
    font: 700 28px/1.1 var(--condensed);
  }
  @media (min-width: 1024px) {
    .slip {
      padding: 48px 12%;
    }
  }
</style>
