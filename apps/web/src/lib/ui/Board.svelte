<script lang="ts">
  import { goto } from '$app/navigation';
  import { resolve } from '$app/paths';
  import type { BoardRow as Line } from '@commend/core/boards';
  import type { NetworkName } from '@commend/core/networks';
  import type { Snippet } from 'svelte';
  import { BOARDS, canShowMore, PERIODS, queryOf, SORTS, STEP, type Choice } from '../board.ts';
  import { figuresOf, headingsOf } from '../figures.ts';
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
    /** Null while it loads. */
    found: Found | null;
    currencies: string[];
    onretry: () => void;
  } = $props();

  // Another board's lines must not stand under this one's name while it loads.
  const shown = $derived(found?.choice.board === choice.board ? found : null);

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
  const BLANK = {
    id: '',
    rank: 0,
    name: '',
    avatarUrl: null,
    value: '00.00',
    latest: '2000-01-10',
  };
  const blankFigures = $derived(figuresOf({ ...BLANK, tippers: 0, tips: 0 }, choice.board));
  const headings = $derived.by(() => {
    const { board, currency, sort } = shown?.choice ?? choice;
    const { [sort]: ranked, ...others } = headingsOf(board, currency);
    return [...Object.values(others), ranked];
  });
  const signIn = $derived(
    `${resolve('/auth/github')}?to=${encodeURIComponent(to({ board: 'mine' }))}`,
  );
</script>

{#snippet lines(rows: Snippet)}
  <div class="lines">
    <!-- Each line says its own labels to a screen reader. -->
    <p class="headings" aria-hidden="true">
      {#each headings as heading (heading)}<span>{heading}</span>{/each}
    </p>
    {@render rows()}
  </div>
{/snippet}

<section class="board dark" aria-label="Board" aria-busy={!shown}>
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
          <option value="">All</option>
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

  {#if !shown}
    <p class="unseen" role="status">Loading the board</p>
    {#snippet blank()}
      <ol aria-hidden="true">
        {#each { length: 5 }, index (index)}
          <BoardRow rank={index + 1} figures={blankFigures} sort={choice.sort} />
        {/each}
      </ol>
    {/snippet}
    {@render lines(blank)}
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
          <a
            class="button"
            href={resolve('/[network=network]/tip', { network })}
            target="_blank"
            rel="noopener"
          >
            Tip someone
          </a>
          {#if choice.period !== 'all'}
            <a class="button" href={to({ period: 'all' })} data-sveltekit-reset="false">
              Show all time
            </a>
          {/if}
        </div>
      {/if}
    </div>
  {:else}
    {#snippet ranked()}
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
    {/snippet}
    {@render lines(ranked)}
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
  /* Quiet, so that the leader is the brightest thing on the board. */
  .board select,
  .board input {
    border-color: rgb(255 255 255 / 55%);
    background-color: transparent;
    color: #fff;
  }
  .board select {
    background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='8'%3E%3Cpath d='M1 1l5 5 5-5' fill='none' stroke='%23fff' stroke-width='2'/%3E%3C/svg%3E");
  }
  .board select:hover,
  .board input:hover {
    border-color: #fff;
  }
  option {
    background: #fff;
    color: var(--ink);
  }
  .headings {
    display: none;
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
    .lines {
      display: grid;
      grid-template-columns: 28px minmax(0, 1fr) repeat(4, auto);
      column-gap: 28px;
    }
    .lines ol {
      display: grid;
      grid-column: 1 / -1;
      grid-template-columns: subgrid;
    }
    .headings {
      display: grid;
      grid-column: 1 / -1;
      grid-template-columns: subgrid;
      padding: 0 20px 6px;
      font-size: 14px;
      text-align: right;
    }
    .headings :first-child {
      grid-column: 3;
    }
    .message {
      padding: 32px 20px;
    }
  }
</style>
