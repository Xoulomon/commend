<script lang="ts">
  import { CONNECT_PATH, type ThreadView } from '@commend/core/extension';
  import { untrack } from 'svelte';
  import { browser } from 'wxt/browser';
  import Avatar from '../../../web/src/lib/ui/Avatar.svelte';
  import { stateWord } from '../../../web/src/lib/tips.ts';
  import { readThread, type Thread } from '../../lib/github.ts';
  import { APP, ask, type Account } from '../../lib/messages.ts';
  import Tip from '../../ui/Tip.svelte';

  let account = $state.raw<Account | null | undefined>();
  let thread = $state.raw<Thread | null>(null);
  let view = $state.raw<ThreadView | null>(null);
  let receiver = $state<string | null>(null);
  let typed = $state('');

  /** The thread comes from the address, so this works even when GitHub's page can't be read. */
  async function start() {
    const [[tab], connected] = await Promise.all([
      browser.tabs.query({ active: true, currentWindow: true }),
      ask({ type: 'account' }).catch(() => null),
    ]);
    thread = readThread(tab?.url ?? '');
    if (thread && tab?.id !== undefined) {
      receiver = await browser.tabs.sendMessage(tab.id, 'author').catch(() => null);
    }
    account = connected;
  }
  $effect(() => untrack(() => void start()));

  function choose(event: SubmitEvent) {
    event.preventDefault();
    receiver = typed.trim().replace(/^@/, '') || null;
  }
  async function disconnect() {
    await ask({ type: 'disconnect' }).catch(() => null);
    account = null;
  }
</script>

{#snippet out(href: string, words: string)}
  <a {href} target="_blank" rel="noopener">{words}</a>
{/snippet}

<div class="ground" data-court={view && (view.network === 'mainnet' ? 'grass' : 'clay')}>
  <header>
    <b>Commend</b>
    {#if account}
      <span>
        <Avatar login={account.login} url={account.avatarUrl} size={24} /> @{account.login}
      </span>
    {/if}
  </header>
  <main>
    {#if account === undefined}
      <p>Looking at this page</p>
    {:else if account === null}
      <p>Connect the extension to your Commend account first.</p>
      <a class="button primary" href="{APP}{CONNECT_PATH}" target="_blank" rel="noopener">
        Connect
      </a>
    {:else if !thread}
      <p>Open a pull request or issue on GitHub, then press Tip beside someone's name.</p>
    {:else if receiver}
      {#key receiver}
        <Tip
          repo={thread.repo}
          number={thread.number}
          {receiver}
          onview={(shown) => (view = shown)}
        />
      {/key}
      <button class="link" type="button" onclick={() => (receiver = null)}>Tip someone else</button>
      {#if view && view.tips.length > 0}
        <section>
          <h2>Tips on this thread</h2>
          <ul>
            {#each view.tips as tip (tip.id)}
              <li>
                <a href="{APP}/{view.network}/tip/{tip.id}" target="_blank" rel="noopener">
                  <b>{tip.amount} {tip.currency}</b>
                  <span class="to">@{tip.to}</span>
                  <span>{stateWord(tip.state)}</span>
                </a>
              </li>
            {/each}
          </ul>
        </section>
      {/if}
    {:else}
      <form class="field" onsubmit={choose}>
        <label for="name">Whose work on {thread.repo}#{thread.number} do you want to tip?</label>
        <input
          id="name"
          placeholder="@name"
          autocomplete="off"
          spellcheck="false"
          bind:value={typed}
        />
        <button class="button primary" disabled={!typed.trim()}>Continue</button>
      </form>
    {/if}
  </main>
  {#if account}
    <footer>
      {@render out(`${APP}/${view?.network ?? 'testnet'}/settings/sending`, 'Sending limits')}
      <button class="link" type="button" onclick={disconnect}>Disconnect</button>
    </footer>
  {/if}
</div>

<style>
  :global(body),
  :global(p) {
    margin: 0;
  }
  /* Ink until Commend says which court this repository plays on. */
  .ground {
    width: 376px;
    background: var(--court) var(--texture);
    color: #fff;
    font: 400 16px/1.5 var(--text);
    font-variant-numeric: tabular-nums;
  }
  .ground:not([data-court]) {
    --court: var(--ink);
    --court-deep: var(--ink);
    --texture: none;
  }
  .ground :global(.patch) {
    padding: 0;
  }
  header,
  footer {
    display: flex;
    justify-content: space-between;
    align-items: center;
    min-height: 48px;
    padding: 0 16px;
  }
  header {
    background: var(--court-deep);
    border-bottom: 3px solid var(--line);
  }
  header b {
    font: 800 28px/1 var(--condensed);
  }
  header span {
    display: flex;
    gap: 8px;
    align-items: center;
    font-weight: 600;
  }
  footer {
    border-top: 3px solid var(--line);
  }
  main {
    display: grid;
    gap: 16px;
    justify-items: start;
    padding: 16px;
  }
  main > :global(.patch),
  main > form,
  section {
    justify-self: stretch;
  }
  p,
  h2,
  ul {
    margin: 0;
    padding: 0;
  }
  h2 {
    font: 800 20px/1 var(--condensed);
  }
  li {
    list-style: none;
    border-bottom: 1px solid var(--line);
  }
  li a {
    display: flex;
    gap: 12px;
    align-items: baseline;
    min-height: 40px;
    padding-top: 6px;
    text-decoration: none;
  }
  li a:hover .to {
    text-decoration: underline;
  }
  li b {
    font: 800 20px/1.2 var(--condensed);
  }
  .to {
    flex: 1;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  form .button {
    margin-top: 6px;
  }
</style>
