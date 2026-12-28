<script lang="ts">
  import { resolve } from '$app/paths';
  import { invalidateAll } from '$app/navigation';
  import { APP_NAME } from '@commend/core/app';
  import { sender } from '#lib/tips.ts';
  import Avatar from '#lib/ui/Avatar.svelte';
  import Slip from '#lib/ui/Slip.svelte';
  import Status from '#lib/ui/Status.svelte';
  import TipSlip from '#lib/ui/TipSlip.svelte';

  let { data } = $props();
  const { network } = $derived(data);
  // A real tip when there is one. Otherwise the thread says that it is an example.
  const real = $derived(
    data.tips?.find(({ from, isHidden, note }) => from && !isHidden && note) ??
      data.tips?.find(({ from, isHidden }) => from && !isHidden) ??
      null,
  );
  const shown = $derived(
    real ?? {
      ...{ from: 'mina', to: 'tunde', amount: '5', currency: 'USDC', note: 'the careful review' },
      ...{ isHidden: false, state: 'paid' as const },
    },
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

<div class="halves">
  <section class="section opening">
    <h1>Tip the people behind a pull request</h1>
    <p class="lead">
      Comment <code>/tip @name 5 USDC</code> and {APP_NAME} pays them on Stellar.
    </p>

    <ol class="thread">
      <li>
        <h2>Someone comments</h2>
        <div class="comment">
          <Avatar login={shown.from ?? 'a'} />
          <p>
            <b>{shown.from}</b>
            <code>
              /tip @{shown.to}
              {shown.amount}
              {shown.currency}{shown.note ? ` for ${shown.note}` : ''}
            </code>
          </p>
        </div>
      </li>
      <li>
        <h2>The bot checks and replies</h2>
        <div class="comment">
          <Avatar login="c" />
          <p>
            <b>{APP_NAME.toLowerCase()}</b>
            {sender(shown)} tipped @{shown.to}
            {shown.amount}
            {shown.currency}{shown.note ? ` for "${shown.note}"` : ''}.
            {shown.state === 'paid' ? 'Paid.' : `@${shown.to}, it's waiting for you.`}
          </p>
        </div>
      </li>
      <li>
        <h2>Anyone can check the receipt</h2>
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
      <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- on GitHub -->
      <a class="button primary" href={data.install}>Add {APP_NAME} to a repository</a>
    {:else if data.isDemo}
      <a class="button primary" href={resolve('/[network=network]/practice', { network })}>
        Try it on the practice thread
      </a>
    {/if}
  </section>

  <section class="section stack latest" aria-labelledby="latest">
    <h2 id="latest">Latest tips</h2>
    {#if data.tips === null}
      <Status tone="fault">The latest tips didn't load. Your tips aren't affected.</Status>
      <button class="button" type="button" onclick={() => invalidateAll()}>Try again</button>
    {:else if data.tips.length === 0}
      <p>No tips here yet. Send the first one.</p>
      <a class="button" href={resolve('/[network=network]/tip', { network })}>Tip someone</a>
    {:else}
      <ul class="stack wide">
        {#each data.tips as tip (tip.id)}
          <li class="wide"><TipSlip {tip} {network} /></li>
        {/each}
      </ul>
    {/if}
  </section>
</div>

<style>
  .opening h1 {
    font-size: 44px;
  }
  .lead {
    margin: 12px 0 32px;
  }
  .lead code {
    font-size: 16px;
  }
  .thread {
    margin-bottom: 32px;
  }
  .thread > li {
    display: grid;
    gap: 12px;
    padding: 20px 0;
    border-top: 1px solid var(--line);
  }
  h2 {
    font-size: 20px;
  }
  .latest h2 {
    font-size: 28px;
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
  @media (min-width: 768px) {
    .opening h1 {
      font-size: 72px;
      line-height: 0.92;
    }
    .thread > li {
      grid-template-columns: 200px 1fr;
      gap: 24px;
      padding: 32px 0;
    }
    .comment {
      font-size: 20px;
    }
    .comment code {
      font-size: 20px;
    }
  }
</style>
