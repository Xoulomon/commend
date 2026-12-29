<script lang="ts">
  import { applyAction, enhance } from '$app/forms';
  import { invalidateAll } from '$app/navigation';
  import { resolve } from '$app/paths';
  import Avatar from '#lib/ui/Avatar.svelte';
  import Status from '#lib/ui/Status.svelte';
  import TipSlip from '#lib/ui/TipSlip.svelte';

  let { data, form } = $props();
  let body = $state('/tip @tunde 5 XLM for the careful fix');
  let isPosting = $state(false);
  const { network } = $derived(data);
  const NAMES: Record<string, string> = {
    '👀': 'Read',
    '🚀': 'Sent',
    '😕': 'Refused',
  };
  const examples = [
    '/tip @tunde 5 XLM',
    '/tip team 12 XLM',
    '/tip @kofi 25 XLM',
    '/tip @bob 5 XLM',
  ];

  // The worker is a separate process, so look often while it works and now and then otherwise.
  $effect(() => {
    const timer = setInterval(() => void invalidateAll(), data.isWorking ? 1200 : 10_000);
    return () => clearInterval(timer);
  });
</script>

<svelte:head><title>Practice thread</title></svelte:head>

<div class="section stack">
  <h1>Bound the retry loop in the job queue</h1>
  <p>Pull request #42 in mina/centre-court, by @tunde. Reviewed by @ada and @kofi.</p>
  <p class="lead"><b>This thread is made up. The Stellar testnet payments are real.</b></p>
</div>
<div class="halves practice">
  <form
    class="section comment"
    method="POST"
    {@attach enhance(() => {
      isPosting = true;
      return async ({ result }) => {
        await applyAction(result);
        if (result.type === 'success') body = '';
        await invalidateAll();
        isPosting = false;
      };
    })}
  >
    <Avatar login={data.writer} size={44} />
    <div class="stack">
      <h2>Comment as {data.writer}</h2>
      <div class="field wide">
        <label for="body">Your comment</label>
        <textarea id="body" name="body" class="mono" rows="3" bind:value={body}></textarea>
      </div>
      {#if form?.problem}<Status tone="fault">{form.problem}</Status>{/if}
      <button class="button primary" disabled={isPosting || !body.trim()} aria-busy={isPosting}>
        {isPosting ? 'Posting' : 'Comment'}
      </button>
      <p>Or start from one of these:</p>
      <ul class="examples">
        {#each examples as example (example)}
          <li>
            <button class="link mono" type="button" onclick={() => (body = example)}>
              {example}
            </button>
          </li>
        {/each}
      </ul>
    </div>
  </form>

  <section class="section stack bot" aria-labelledby="reply">
    {#if data.newest}
      <h2>Newest receipt</h2>
      {#key data.newest.id}
        <div class="wide"><TipSlip tip={data.newest} {network} arriving /></div>
      {/key}
    {/if}
    <h2 id="reply">The bot's reply</h2>
    <p>It keeps one comment per thread and rewrites it each time.</p>
    {#if data.isWorking}<Status tone="working">Checking and paying on Stellar</Status>{/if}
    <ol class="reply wide">
      {#each data.reply.toReversed() as pieces, index (data.reply.length - index)}
        <li>
          {#each pieces as { text, href, isCode }, at (at)}
            {#if href}
              <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- the bot's links -->
              <a {href} target="_blank" rel="noopener">{text}</a>
            {:else if isCode}<code>{text}</code>{:else}{text}{/if}
          {/each}
        </li>
      {:else}
        <li>Nothing yet.</li>
      {/each}
    </ol>
    <p>
      Mina's limits decide what gets through.
      <a
        href={resolve('/[network=network]/settings/sending', { network })}
        target="_blank"
        rel="noopener"
      >
        Change them
      </a> as Mina, then try a bigger tip.
    </p>
  </section>

  <section class="thread" aria-label="Comments, newest first">
    <ol>
      {#each data.comments.toReversed() as { id, author, body: text, reactions } (id)}
        <li class="section comment">
          <Avatar login={author} size={44} />
          <div>
            <h2>{author}</h2>
            <p class="mono said">{text}</p>
            {#if reactions.length > 0}
              <p class="reactions">
                {#each reactions as reaction (reaction)}
                  <span><span aria-hidden="true">{reaction}</span> {NAMES[reaction]}</span>
                {/each}
              </p>
            {/if}
          </div>
        </li>
      {:else}
        <li class="section"><p>No comments yet. Write the first one.</p></li>
      {/each}
    </ol>
  </section>
</div>

<style>
  .comment {
    display: grid;
    grid-template-columns: 44px 1fr;
    gap: 16px;
  }
  .comment > div {
    min-width: 0;
  }
  ol > .section + .section {
    border-top: 1px solid var(--line);
  }
  /* The command and its result share the first screen. On phones the thread comes last. */
  @media (min-width: 1024px) {
    .practice {
      grid-template-rows: auto 1fr;
    }
    .bot {
      grid-area: 1 / 2 / span 2;
    }
    .practice > .thread {
      grid-area: 2 / 1;
      border-top: var(--painted);
      border-left: 0;
    }
  }
  .said {
    margin-top: 6px;
    white-space: pre-wrap;
  }
  .reactions {
    display: flex;
    gap: 16px;
    margin-top: 8px;
    font-size: 14px;
  }
  textarea {
    resize: vertical;
  }
  textarea.mono {
    font: 400 14px/1.6 var(--mono);
  }
  .examples {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 20px;
  }
  .reply li {
    padding: 12px 0;
    border-top: 1px solid var(--line);
    overflow-wrap: anywhere;
  }
</style>
