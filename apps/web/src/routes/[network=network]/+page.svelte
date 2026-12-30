<script lang="ts">
  import { resolve } from '$app/paths';
  import { untrack } from 'svelte';
  import { invalidate } from '$app/navigation';
  import { APP_NAME } from '@commend/core/app';
  import { TIPS } from '#lib/board.ts';
  import { follow } from '#lib/live.ts';
  import { sender } from '#lib/tips.ts';
  import Avatar from '#lib/ui/Avatar.svelte';
  import CopyButton from '#lib/ui/CopyButton.svelte';
  import TipLine from '#lib/ui/TipLine.svelte';
  import Board from '#lib/ui/Board.svelte';
  import Slip from '#lib/ui/Slip.svelte';
  import Slips from '#lib/ui/Slips.svelte';
  import Status from '#lib/ui/Status.svelte';
  import TipSlip from '#lib/ui/TipSlip.svelte';

  let { data } = $props();
  const { network } = $derived(data);
  // What is there stays until its successor arrives, so that only changed digits flip.
  // svelte-ignore state_referenced_locally
  let latest = $state.raw(data.shown instanceof Promise ? null : data.shown);
  $effect.pre(() => {
    const next = data.shown;
    if (!(next instanceof Promise)) {
      latest = next;
      return;
    }
    let isStale = false;
    void next.then((value) => {
      if (!isStale) latest = value;
    });
    return () => (isStale = true);
  });
  const shown = $derived(latest?.network === network ? latest : null);
  const tips = $derived(shown?.tips);
  // A real tip when there is one. Otherwise the thread says that it is an example.
  const real = $derived(
    tips?.find(({ from, isHidden, note }) => from && !isHidden && note) ??
      tips?.find(({ from, isHidden }) => from && !isHidden) ??
      null,
  );
  const example = $derived(
    real ?? {
      ...{ from: 'mina', to: 'tunde', amount: '5', currency: 'USDC', note: 'the careful review' },
      ...{ isHidden: false, state: 'paid' as const },
    },
  );
  let to = $state('');
  let amount = $state('5');
  // svelte-ignore state_referenced_locally
  let currency = $state(data.currencies.includes('USDC') ? 'USDC' : (data.currencies[0] ?? 'XLM'));
  let note = $state('');
  const command = $derived(
    `/tip @${to || 'name'} ${amount || '5'} ${currency}${note ? ` for ${note}` : ''}`,
  );

  $effect(() =>
    follow(
      network,
      untrack(() => shown?.stamp ?? null),
    ),
  );
</script>

<svelte:head><title>{APP_NAME}</title></svelte:head>

{#if data.setup?.error}
  <div class="section">
    <Status tone="fault">
      The demo can't finish its setup yet. It stopped at "{data.setup.step}": {data.setup.error}. It
      keeps trying; reload this page in a minute.
    </Status>
  </div>
{:else if data.setup && !data.setup.ready}
  <div class="section">
    <Status tone="working">
      The demo is setting itself up on the Stellar testnet. Now: {data.setup.step}. Reload in a
      minute.
    </Status>
  </div>
{/if}

<div class="home">
  <div class="section stack first">
    <div>
      <h1>Tip the people behind open source.</h1>
      <p class="lead">
        For an issue, a pull request, a review or a helpful comment: write one line in the thread
        and
        {APP_NAME} pays them on Stellar.
      </p>
    </div>
    <div class="wide">
      <TipLine bind:to bind:amount bind:currency bind:note currencies={data.currencies}>
        <CopyButton text={command} what="this comment" isNamed />
        <span class="small">Then paste it on GitHub, where {APP_NAME} is installed.</span>
      </TipLine>
    </div>
    <div class="wide">
      <Board
        {network}
        choice={data.choice}
        found={shown?.board ?? null}
        currencies={data.currencies}
        onretry={() => invalidate(TIPS)}
      />
    </div>
  </div>

  <section class="section stack latest" aria-labelledby="latest">
    <h2 id="latest">Latest tips</h2>
    {#if tips === undefined}
      <p>Loading</p>
    {:else if tips === null}
      <Status tone="fault">The latest tips didn't load. Your tips aren't affected.</Status>
      <button class="button" type="button" onclick={() => invalidate(TIPS)}>Try again</button>
    {:else if tips.length === 0}
      <p>No tips here yet. Send the first one.</p>
      <a
        class="button"
        href={resolve('/[network=network]/tip', { network })}
        target="_blank"
        rel="noopener"
      >
        Tip someone
      </a>
    {:else}
      <Slips {tips} {network} />
    {/if}
  </section>

  <section class="section how" aria-labelledby="how">
    <h2 id="how">How a tip happens</h2>
    <ol class="thread">
      <li>
        <h3>Someone comments</h3>
        <div class="comment">
          <Avatar login={example.from ?? 'a'} />
          <p>
            <b>{example.from}</b>
            <code>
              /tip @{example.to}
              {example.amount}
              {example.currency}{example.note ? ` for ${example.note}` : ''}
            </code>
          </p>
        </div>
      </li>
      <li>
        <h3>The bot checks and replies</h3>
        <div class="comment">
          <Avatar login="c" />
          <p>
            <b>{APP_NAME.toLowerCase()}</b>
            {sender(example)} tipped @{example.to}
            {example.amount}
            {example.currency}{example.note ? ` for "${example.note}"` : ''}.
            {example.state === 'paid' ? 'Paid.' : `@${example.to}, it's waiting for you.`}
          </p>
        </div>
      </li>
      <li>
        <h3>Anyone can check the receipt</h3>
        <div class="receipt">
          {#if real}
            <TipSlip tip={real} {network} />
          {:else}
            <Slip><p>An example. Real tips appear here once someone sends one.</p></Slip>
          {/if}
        </div>
      </li>
    </ol>
    {#if data.install}
      <div class="start">
        <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- on GitHub -->
        <a class="button primary" href={data.install} target="_blank" rel="noopener">
          Add {APP_NAME} to a repository
        </a>
        <a class="button" href={resolve('/extension')} target="_blank" rel="noopener">
          Get the browser extension
        </a>
      </div>
    {:else if data.isDemo}
      <a
        class="button primary"
        href={resolve('/[network=network]/practice', { network })}
        target="_blank"
        rel="noopener"
      >
        Try it on the practice thread
      </a>
    {/if}
  </section>
</div>

<style>
  /* The command reads as one piece. */
  .home > * {
    min-width: 0;
  }
  .home > * + * {
    border-top: var(--rule);
  }
  /* The slips keep to their side of the centre line, all the way down. */
  @media (min-width: 1024px) {
    .home {
      display: grid;
      grid-template: auto 1fr / 2fr 1fr;
    }
    .home > .latest {
      grid-area: 1 / 2 / span 2;
      border-top: 0;
      border-left: var(--rule);
    }
    .how {
      grid-area: 2 / 1;
    }
  }
  h1 {
    font-size: 28px;
  }
  .first {
    gap: 20px;
  }
  .lead {
    margin-top: 6px;
    font-size: 16px;
  }
  .thread {
    margin: 20px 0 32px;
  }
  .thread > li {
    display: grid;
    gap: 12px;
    padding: 20px 0;
    border-top: 1px solid var(--line);
  }
  .comment {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 12px;
  }
  .comment b {
    display: block;
  }
  .receipt {
    max-width: 420px;
  }
  .start {
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
  }
  @media (min-width: 768px) {
    h1 {
      font-size: 44px;
    }
    .lead {
      font-size: 20px;
    }
    .thread > li {
      grid-template-columns: 200px 1fr;
      gap: 24px;
      padding: 24px 0;
    }
    .comment code {
      font-size: 16px;
    }
  }
</style>
