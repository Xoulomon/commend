<script lang="ts">
  import {
    CONNECT_PATH,
    type CurrencyView,
    type ThreadView,
    type TipPost,
  } from '@commend/core/extension';
  import { formatAmount, parseAmount } from '@commend/core/money';
  import { untrack } from 'svelte';
  import Avatar from '../../web/src/lib/ui/Avatar.svelte';
  import Slip from '../../web/src/lib/ui/Slip.svelte';
  import Status from '../../web/src/lib/ui/Status.svelte';
  import { networkLabel } from '../../web/src/lib/format.ts';
  import { APP, ask, Problem } from '../lib/messages.ts';

  /** One tip on a slip, from who to sent. The panel and the popup both show it. */
  let {
    repo,
    number,
    receiver,
    onview,
    onclose,
  }: {
    repo: string;
    number: number;
    receiver: string;
    onview?: (view: ThreadView) => void;
    onclose?: () => void;
  } = $props();

  const MAX_NOTE = 120;
  let view = $state.raw<ThreadView | null>(null);
  let problem = $state.raw<Problem | null>(null);
  let code = $state('');
  let preset = $state('');
  let other = $state('');
  let note = $state('');
  let isSending = $state(false);
  let sentTo = $state<string | null>(null);
  /** What was sent when no answer came. It is asked about again as it was, never changed. */
  let unsure = $state.raw<TipPost | null>(null);
  // One for each tip, so that sending it twice posts it once.
  const requestId = crypto.randomUUID();

  const currency = $derived(view?.currencies.find((each) => each.code === code));
  const presets = $derived(code === 'XLM' ? ['5', '10', '25'] : ['2', '5', '10']);
  const typed = $derived(preset === 'other' ? other.trim() : preset);
  const amount = $derived(parseAmount(typed));
  const objection = $derived(currency && object(currency));
  const settings = $derived(`${APP}/${view?.network}/settings/sending`);

  const ARRIVALS = {
    now: () => 'Paid straight away',
    no_wallet: () => 'Held until they add a wallet',
    not_accepted: (coin: string) => `Held until their wallet accepts ${coin}`,
    changing_wallet: () => 'Held until they finish changing wallets',
  };

  /** Why this amount would be refused, and what would help. The contract decides; this only says so
   * sooner. */
  function object({ code, minimum, tab, left, isDaily, perTip }: CurrencyView) {
    const say = (text: string, link?: string) => ({ text, link });
    if (tab === 'closed') {
      return say(`Your ${code} Tab is closed, so this can't be sent.`, 'Open a Tab');
    }
    if (preset === 'other' && other.trim() === '') return null;
    if (!amount.ok) {
      return amount.error === 'TooPrecise'
        ? say('An amount can have at most 7 decimals.')
        : say('Use a plain number, such as 5 or 0.25.');
    }
    if (amount.units < unitsOf(minimum)) return say(`The smallest tip is ${minimum} ${code}.`);
    if (perTip !== null && amount.units > unitsOf(perTip)) {
      return say(`That's over your limit of ${perTip} ${code} per tip.`, 'Change limits');
    }
    if (left !== null && amount.units > unitsOf(left)) {
      const text = isDaily
        ? `That's over the ${left} ${code} you have left today.`
        : `Your Tab has ${left} ${code} left.`;
      return say(text, 'Change limits');
    }
    return null;
  }
  function unitsOf(text: string): bigint {
    const parsed = parseAmount(text);
    return parsed.ok ? parsed.units : 0n;
  }

  async function load() {
    problem = null;
    try {
      const answer = await ask({ type: 'thread', repo, number, receiver });
      view = answer;
      code = answer.currencies[0]!.code;
      preset = code === 'XLM' ? '5' : '2';
      onview?.(answer);
    } catch (error) {
      problem = error as Problem;
    }
  }
  $effect(() => untrack(() => void load()));

  function choose(next: string) {
    code = next;
    if (preset !== 'other') preset = presets[0]!;
  }

  async function send(event: SubmitEvent) {
    event.preventDefault();
    if (isSending || !event.isTrusted) return;
    if (!unsure && (!view || !currency || !amount.ok || objection)) return;
    const tip: TipPost = unsure ?? {
      ...{
        requestId,
        network: view!.network,
        repo: view!.repo,
        number,
        receiver: view!.receiver!.login,
      },
      ...{ amount: formatAmount(amount.ok ? amount.units : 0n), currency: code },
      note: note.trim().replace(/\s+/g, ' '),
    };
    isSending = true;
    problem = null;
    try {
      sentTo = (await ask({ type: 'post', tip })).url;
    } catch (error) {
      problem = error as Problem;
      unsure = ['Unsure', 'Unconfirmed'].includes(problem.code) ? tip : null;
    } finally {
      isSending = false;
    }
  }
</script>

{#snippet out(href: string, words: string)}
  <a {href} target="_blank" rel="noopener">{words}</a>
{/snippet}

<!-- The slip lies on a patch of the network's colour. Until Commend names the network it is black. -->
<div class={['patch', { dark: !view }]} data-network={view?.network}>
  <div class="strip">
    <b>{view ? networkLabel(view.network) : 'Commend'}</b>
    {#if onclose}<button class="link" type="button" onclick={onclose}>Close</button>{/if}
  </div>
  <Slip>
    <div class="who">
      {#key view}<Avatar login={receiver} url={view?.receiver?.avatarUrl} size={44} />{/key}
      <div>
        <h2>@{view?.receiver?.login ?? receiver}</h2>
        <p class="small soft">{view?.repo ?? repo}#{number}</p>
      </div>
    </div>

    {#if sentTo}
      <div class="part">
        <Status>
          Posted. Commend will check @{view!.receiver!.login}'s work, then reply in the thread.
        </Status>
        {@render out(sentTo, 'See the comment')}
      </div>
    {:else if view && currency && view.receiver}
      <form onsubmit={send}>
        <p class="arrival">{ARRIVALS[currency.arrival ?? 'no_wallet'](code)}</p>
        <fieldset disabled={isSending || unsure !== null}>
          <legend class="label">Amount</legend>
          <div class="amounts">
            {#each presets as value (value)}
              <label><input type="radio" name="amount" {value} bind:group={preset} />{value}</label>
            {/each}
            <label class="own">
              <input type="radio" name="amount" value="other" bind:group={preset} />Other
            </label>
          </div>
          {#if preset === 'other' || view.currencies.length > 1}
            <div class="pair">
              {#if preset === 'other'}
                <div class="field">
                  <label for="own-amount">Your own amount</label>
                  <input
                    id="own-amount"
                    class="figure"
                    inputmode="decimal"
                    autocomplete="off"
                    bind:value={other}
                    aria-invalid={Boolean(objection && other)}
                    aria-describedby="objection"
                  />
                </div>
              {/if}
              {#if view.currencies.length > 1}
                <div class="field">
                  <label for="currency">Currency</label>
                  <select
                    id="currency"
                    value={code}
                    onchange={(e) => choose(e.currentTarget.value)}
                  >
                    {#each view.currencies as each (each.code)}<option>{each.code}</option>{/each}
                  </select>
                </div>
              {/if}
            </div>
          {/if}
          <div class="field">
            <label for="note">Note <span class="soft">(optional)</span></label>
            <input
              id="note"
              maxlength={MAX_NOTE}
              autocomplete="off"
              aria-describedby="note-help"
              bind:value={note}
            />
            <span id="note-help" class="small soft">Public. Up to 120 characters</span>
          </div>
        </fieldset>

        <div class="limits" id="objection">
          {#if objection}
            <Status tone="fault">{objection.text}</Status>
            {#if objection.link}{@render out(settings, objection.link)}{/if}
          {:else if currency.tab === 'none'}
            <p>Open a Tab to send this. You can post it now and we'll keep it for 24 hours.</p>
            {@render out(settings, 'Open a Tab')}
          {:else}
            <p class="soft">
              {currency.left}
              {code} left {currency.isDaily ? 'today' : 'in your Tab'}{currency.perTip === null
                ? ''
                : `, ${currency.perTip} per tip`}
            </p>
          {/if}
        </div>
        {#if problem}
          <Status tone="fault">{problem.message}</Status>
          {#if problem.code === 'SignInAgain'}{@render out(`${APP}${CONNECT_PATH}`, 'Sign in')}{/if}
        {/if}

        <button
          class="button primary"
          disabled={!unsure && (!amount.ok || Boolean(objection))}
          aria-disabled={isSending}
          aria-busy={isSending}
        >
          {#if isSending}Posting
          {:else if unsure}Check again
          {:else}
            Send {amount.ok ? formatAmount(amount.units) : ''}
            {code}{view.network === 'mainnet' ? ' of real money' : ''}
          {/if}
        </button>
      </form>
    {:else if problem}
      <div class="part">
        {#if problem.code === 'NotConnected'}
          <p>{problem.message}</p>
          <a class="button primary" href="{APP}{CONNECT_PATH}" target="_blank" rel="noopener">
            Connect
          </a>
        {:else}
          <Status tone="fault">{problem.message}</Status>
          {#if problem.code === 'SignInAgain'}{@render out(`${APP}${CONNECT_PATH}`, 'Sign in')}
          {:else if problem.code === 'NotInstalled'}{@render out(`${APP}/extension/add`, 'Add it')}
          {:else if !['OwnTip', 'NotAPerson', 'NoSuchAccount'].includes(problem.code)}
            <button class="button" type="button" onclick={load}>Try again</button>
          {/if}
        {/if}
      </div>
    {:else}
      <div class="part"><Status tone="working">Reading your limits</Status></div>
    {/if}
  </Slip>
</div>

<style>
  .patch {
    padding: 0 8px 12px;
    background: var(--ink);
    color: #fff;
  }
  .patch[data-network] {
    background: var(--ground) var(--texture);
    color: var(--ink);
  }
  .strip {
    display: flex;
    justify-content: space-between;
    align-items: center;
    min-height: 44px;
    padding: 0 12px;
  }
  .strip .link {
    min-height: 44px;
  }
  h2 {
    margin: 0;
  }
  h2 {
    font: 800 28px/1 var(--condensed);
    overflow-wrap: anywhere;
  }
  .small {
    font-size: 14px;
  }
  .soft {
    color: var(--ink-soft);
  }
  .who {
    display: flex;
    gap: 12px;
    align-items: center;
    padding-bottom: 12px;
    border-bottom: 1px solid var(--ink);
  }
  .who > div {
    min-width: 0;
  }
  .who p {
    overflow-wrap: anywhere;
  }
  form,
  fieldset,
  .part,
  .limits {
    display: grid;
    gap: 12px;
  }
  .part {
    justify-items: start;
    padding-top: 12px;
  }
  .limits {
    gap: 2px;
    justify-items: start;
    min-height: 24px;
  }
  .arrival {
    padding: 8px 0;
    border-bottom: 1px solid #c9cfcb;
    font-weight: 600;
  }
  fieldset {
    min-width: 0;
    margin: 0;
    padding: 0;
    border: 0;
  }
  legend {
    padding: 0;
    margin-bottom: 6px;
  }
  /* The figure is the one thing to decide, so it is written as large as on the slip's receipt. */
  .amounts {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    border: 2px solid var(--ink);
    border-radius: 6px;
  }
  .amounts label {
    position: relative;
    display: grid;
    place-items: center;
    min-height: 52px;
    font: 800 34px/1 var(--condensed);
    cursor: pointer;
  }
  .amounts label + label {
    border-left: 1px solid var(--ink);
  }
  .amounts .own {
    font: 600 16px/1 var(--text);
  }
  .amounts label:hover {
    background: #e9ede9;
  }
  .amounts label:has(:checked) {
    background: var(--ink);
    color: #fff;
  }
  .amounts label:has(:focus-visible) {
    outline: 3px solid var(--ink);
    outline-offset: 3px;
    border-radius: 3px;
  }
  .amounts input {
    position: absolute;
    inset: 0;
    margin: 0;
    opacity: 0;
    cursor: inherit;
  }
  fieldset:disabled {
    opacity: 0.65;
  }
  .pair {
    display: grid;
    grid-auto-flow: column;
    grid-auto-columns: 1fr;
    gap: 12px;
  }
  .button {
    width: 100%;
  }
</style>
