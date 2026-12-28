<script lang="ts">
  import { goto } from '$app/navigation';
  import { resolve } from '$app/paths';
  import type { BoardRow as Line } from '@commend/core/boards';
  import type { NetworkName } from '@commend/core/networks';
  import { BOARDS, canShowMore, PERIODS, queryOf, SORTS, STEP, type Choice } from '../board.ts';
  import { figuresOf } from '../figures.ts';
  import type { Found } from '../server/board.ts';
  import BoardRow from './BoardRow.svelte';
  import Status from './Status.svelte';

  /** The scoreboard and its filters. Every choice is in the address. */
  let {
    network,
    choice,
    found,
    currencies,
    onretry,
  }: {
    network: NetworkName;
    choice: Choice;
    found: Found | Promise<Found>;
    currencies: string[];
    onretry: () => void;
  } = $props();

  // What is on the board stays there until its successor arrives, so that only changed digits flip.
  // svelte-ignore state_referenced_locally
  let shown = $state.raw(found instanceof Promise ? null : found);
  $effect.pre(() => {
    if (!(found instanceof Promise)) {
      shown = found;
      return;
    }
    let isStale = false;
    void found.then((next) => {
      if (!isStale) shown = next;
    });
    return () => (isStale = true);
  });
  const isLoading = $derived(shown === null || shown.choice.board !== choice.board);

  const isNarrowed = $derived(Boolean(choice.currency || choice.owner || choice.search));
  // svelte-ignore state_referenced_locally
  let isOpen = $state(isNarrowed);
  const home = $derived(resolve('/[network=network]', { network }));
  const to = (change: Partial<Choice>) => home + queryOf({ ...choice, top: STEP, ...change });
  const go = (change: Partial<Choice>) =>
    // eslint-disable-next-line svelte/no-navigation-without-resolve -- `home` is resolved
    goto(to(change), { reset: false, replace: true });

  let typing: ReturnType<typeof setTimeout> | undefined;
  function type(change: Partial<Choice>) {
    clearTimeout(typing);
    typing = setTimeout(() => void go(change), 300);
  }

  function linkTo({ name }: Line): string {
    if (choice.board === 'mine') {
      return resolve('/[network=network]/settings/repositories', { network });
    }
    const [login = '', repo] = name.split('/');
    return repo
      ? resolve('/[network=network]/r/[owner]/[repo]', { network, owner: login, repo })
      : resolve('/[network=network]/u/[login]', { network, login });
  }
  const BLANK = { id: '', rank: 0, name: '', avatarUrl: null, value: '00.00', latest: null };
  const blankFigures = $derived(figuresOf({ ...BLANK, tippers: 0, tips: 0 }, choice.board));
  const signIn = $derived(
    `${resolve('/auth/github')}?to=${encodeURIComponent(to({ board: 'mine' }))}`,
  );
</script>

<section class="board" aria-label="Board" aria-busy={isLoading}>
  <nav aria-label="Boards">
    {#each Object.entries(BOARDS) as [board, name] (board)}
      <!-- eslint-disable svelte/no-navigation-without-resolve -- `home` is resolved -->
      <a
        href={to({ board: board as Choice['board'] })}
        aria-current={choice.board === board ? 'page' : undefined}
        data-sveltekit-reset="false"
      >
        {name}
      </a>
    {/each}
  </nav>

  <form action={home} onsubmit={() => clearTimeout(typing)}>
    <input type="hidden" name="board" value={choice.board} />
    <div class="field">
      <label for="period">Period</label>
      <select
        id="period"
        name="period"
        value={choice.period}
        onchange={({ currentTarget }) => go({ period: currentTarget.value as Choice['period'] })}
      >
        {#each Object.entries(PERIODS) as [value, name] (value)}
          <option {value}>{name}</option>
        {/each}
      </select>
    </div>
    <div class="field">
      <label for="sort">Ranked by</label>
      <select
        id="sort"
        name="sort"
        value={choice.sort}
        onchange={({ currentTarget }) => go({ sort: currentTarget.value as Choice['sort'] })}
      >
        {#each Object.entries(SORTS) as [value, name] (value)}
          <option {value}>
            {value === 'tippers' && choice.board === 'given' ? 'People tipped' : name}
          </option>
        {/each}
      </select>
    </div>
    <button
      class="link more"
      type="button"
      aria-expanded={isOpen}
      aria-controls="filters"
      onclick={() => (isOpen = !isOpen)}
    >
      {isOpen ? 'Fewer filters' : 'More filters'}
    </button>
    <div id="filters" class={['extra', { isOpen }]}>
      <div class="field">
        <label for="currency">Currency</label>
        <select
          id="currency"
          name="currency"
          value={choice.currency}
          onchange={({ currentTarget }) => go({ currency: currentTarget.value })}
        >
          <option value="">All, in dollars</option>
          {#each currencies as code (code)}<option>{code}</option>{/each}
        </select>
      </div>
      <div class="field">
        <label for="owner">Repository owner</label>
        <input
          id="owner"
          name="owner"
          autocomplete="off"
          autocapitalize="none"
          spellcheck="false"
          value={choice.owner}
          oninput={({ currentTarget }) => type({ owner: currentTarget.value.trim() })}
        />
      </div>
      <div class="field">
        <label for="search">Search</label>
        <input
          id="search"
          name="search"
          type="search"
          autocomplete="off"
          autocapitalize="none"
          spellcheck="false"
          value={choice.search}
          oninput={({ currentTarget }) => type({ search: currentTarget.value.trim() })}
        />
      </div>
    </div>
  </form>

  {#if isLoading || !shown}
    <p class="unseen" role="status">Loading the board</p>
    <ol aria-hidden="true">
      {#each { length: 5 }, index (index)}
        <BoardRow rank={index + 1} figures={blankFigures} sort={choice.sort} />
      {/each}
    </ol>
  {:else if shown.state === 'failed'}
    <div class="message">
      <Status tone="fault">The board didn't load. Your tips aren't affected.</Status>
      <button class="button" type="button" onclick={onretry}>Try again</button>
    </div>
  {:else if shown.state === 'sign-in'}
    <div class="message">
      <p>Sign in to see the repositories you run.</p>
      <a class="button" href={signIn} data-sveltekit-reload>Sign in with GitHub</a>
    </div>
  {:else if shown.rows.length === 0}
    <div class="message">
      {#if isNarrowed}
        <p>Nothing matches these filters.</p>
        <a class="button" href={to({ currency: '', owner: '', search: '' })}>Clear the filters</a>
      {:else if choice.board === 'mine'}
        <p>You don't run any public repositories that have Commend.</p>
      {:else}
        <p>
          {choice.period === 'all'
            ? 'No tips yet. Send the first one.'
            : `No tips in the last ${PERIODS[choice.period]}. Try a longer period, or send the first one.`}
        </p>
        <div class="row">
          <a class="button" href={resolve('/[network=network]/tip', { network })}>Tip someone</a>
          {#if choice.period !== 'all'}
            <a class="button" href={to({ period: 'all' })} data-sveltekit-reset="false">
              Show all time
            </a>
          {/if}
        </div>
      {/if}
    </div>
  {:else}
    <ol>
      {#each shown.rows as line (line.id)}
        <BoardRow
          rank={line.rank}
          name={line.name}
          avatar={line.avatarUrl}
          href={linkTo(line)}
          figures={figuresOf(line, shown.choice.board, shown.choice.currency)}
          sort={shown.choice.sort}
        />
      {/each}
    </ol>
    {#if shown.hasMore && canShowMore(choice)}
      <div class="message">
        <a class="button" href={to({ top: choice.top + STEP })} data-sveltekit-reset="false">
          Show more
        </a>
      </div>
    {/if}
  {/if}
</section>
<p class="small notes">
  Rankings can be gamed. We count distinct tippers to make it harder.
  {#if !choice.currency}Values are in US dollars at the time of each tip.{/if}
  {#if shown?.state === 'ready' && shown.unpriced > 0 && !choice.currency}
    {shown.unpriced === 1 ? '1 tip has' : `${shown.unpriced} tips have`} no value, because no price was
    available at the time.
  {/if}
</p>

<style>
  .board {
    background: var(--board);
    color: #fff;
  }
  nav {
    display: flex;
    flex-wrap: wrap;
    gap: 0 20px;
    padding: 4px 12px 0;
  }
  nav a {
    min-height: 44px;
    padding: 10px 0 6px;
    border-bottom: 3px solid transparent;
    font: 700 20px/1.2 var(--condensed);
    text-decoration: none;
  }
  nav a:hover {
    border-color: rgb(255 255 255 / 45%);
  }
  nav [aria-current] {
    border-color: #fff;
  }
  form {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px 12px;
    padding: 12px;
  }
  label {
    font-size: 14px;
    font-weight: 400;
  }
  .more {
    grid-column: 1 / -1;
    justify-self: start;
    min-height: 32px;
    font-size: 14px;
  }
  .extra {
    grid-column: 1 / -1;
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px 12px;
  }
  .extra:not(.isOpen) {
    display: none;
  }
  .extra .field:last-child {
    grid-column: 1 / -1;
  }
  .message {
    display: grid;
    gap: 16px;
    justify-items: start;
    padding: 24px 12px;
    border-top: 1px solid rgb(255 255 255 / 22%);
  }
  .notes {
    margin-top: 12px;
    max-width: 62em;
  }
  @media (min-width: 768px) {
    nav {
      gap: 0 28px;
      padding: 8px 20px 0;
    }
    nav a {
      font-size: 28px;
    }
    form {
      grid-template-columns: repeat(5, 1fr);
      padding: 16px 20px 20px;
    }
    .more {
      display: none;
    }
    .extra,
    .extra:not(.isOpen) {
      display: contents;
    }
    .extra .field:last-child {
      grid-column: auto;
    }
    .message {
      padding: 32px 20px;
    }
  }
</style>
