<script lang="ts">
  import type { Snippet } from 'svelte';
  /** A `/tip` command with its blanks to fill in, in place. */
  let {
    to = $bindable(),
    amount = $bindable(),
    currency = $bindable('USDC'),
    note = $bindable(),
    currencies = [],
    children,
  }: {
    to: string;
    amount: string;
    currency?: string;
    note: string;
    /** Empty when there is nothing to choose. */
    currencies?: string[];
    children?: Snippet;
  } = $props();
  const id = $props.id();
</script>

<div class="line on-slip">
  <p>
    <span>/tip @</span><label class="unseen" for="{id}-to">Who, by GitHub name</label><input
      id="{id}-to"
      bind:value={() => to, (typed) => (to = typed.replaceAll(/[^\w-]/g, '').slice(0, 39))}
      autocomplete="off"
      autocapitalize="none"
      spellcheck="false"
      placeholder="name"
    />
    <label class="unseen" for="{id}-amount">Amount</label><input
      id="{id}-amount"
      bind:value={() => amount, (typed) => (amount = typed.replaceAll(/[^\d.]/g, '').slice(0, 8))}
      inputmode="decimal"
      autocomplete="off"
      placeholder="5"
    />
    {#if currencies.length > 0}
      <label class="unseen" for="{id}-currency">Paid in</label>
      <select id="{id}-currency" bind:value={currency}>
        {#each currencies as code (code)}<option>{code}</option>{/each}
      </select>
    {:else}<span>{currency}</span>{/if}
    <span>for</span>
    <label class="unseen" for="{id}-note">What for</label><input
      id="{id}-note"
      class="note"
      bind:value={note}
      maxlength="120"
      autocomplete="off"
      placeholder="the careful review"
    />
  </p>
  {#if children}<div class="row">{@render children()}</div>{/if}
</div>

<style>
  .line {
    display: grid;
    gap: 14px;
    padding: 16px;
    background: var(--slip);
    border: 2px solid var(--ink);
  }
  p {
    font: 400 16px/2.1 var(--mono);
    letter-spacing: -0.03em;
  }
  input,
  select {
    field-sizing: content;
    min-width: 2ch;
    max-width: 100%;
    margin: 0;
    padding: 4px 3px 2px;
    border: 0;
    border-bottom: 3px solid var(--ink);
    border-radius: 0;
    background: var(--ball);
    color: var(--ink);
    font: inherit;
    line-height: 1.3;
    letter-spacing: inherit;
  }
  /* Browsers that can't fit a field to its words. */
  @supports not (field-sizing: content) {
    input {
      width: 9ch;
    }
    input.note {
      width: 100%;
    }
  }
  input:hover,
  select:hover {
    background: #ffe968;
  }
  input::placeholder {
    color: #5d5000;
    opacity: 1;
  }
</style>
