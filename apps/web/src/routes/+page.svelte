<script lang="ts">
  import { resolve } from '$app/paths';
  import { APP_NAME, REPOSITORY } from '@commend/core/app';
  import { onMount } from 'svelte';
  import { CHAPTERS, KINDS, LISTED, PER_TIP, type Kind } from '#lib/story/chapters.ts';
  import type { createScene, Play } from '#lib/story/scene.ts';
  import Digits from '#lib/ui/Digits.svelte';
  import Slips from '#lib/ui/Slips.svelte';
  import TipLine from '#lib/ui/TipLine.svelte';

  let { data } = $props();
  const NETWORK = 'testnet';

  let canvas: HTMLCanvasElement;
  let sections: HTMLElement[] = $state([]);
  let scene: ReturnType<typeof createScene> | undefined;
  /** 2.5 is halfway between the third chapter and the fourth. */
  let place = $state(0);
  const chapter = $derived(CHAPTERS[Math.min(CHAPTERS.length - 1, Math.floor(place + 0.4))]!);

  let isLampOn = $state(true);
  /** The lamp goes out by itself once, when the thumbs-up is all there is. */
  let wasPutOut = false;
  let taken = $state(0);
  let to = $state('tunde');
  let amount = $state('5');
  let note = $state('catching the double payment');
  let sent = $state(0);
  let posted = $state.raw({ to: 'tunde', amount: '5', note: 'catching the double payment' });
  let tryAmount = $state(8);
  let isClaimed = $state(false);
  let kind = $state<Kind | null>(null);

  const name = $derived(to || 'tunde');
  const command = $derived(`/tip @${name} ${amount || '0'} USDC${note ? ` for ${note}` : ''}`);
  const problem = $derived.by(() => {
    if (!(Number(amount) > 0)) return 'Write an amount above zero.';
    return Number(amount) > PER_TIP ? `That's over your limit of ${PER_TIP} USDC per tip.` : null;
  });
  const reply = $derived(
    `@mina tipped @${posted.to} ${posted.amount} USDC${posted.note ? ` for "${posted.note}"` : ''}. @${posted.to}, it's waiting for you.`,
  );

  function comment(event: SubmitEvent) {
    event.preventDefault();
    if (problem) return;
    posted = { to: name, amount, note };
    isClaimed = false;
    sent++;
  }

  const play = (): Play => ({
    ...{ isLampOn, taken, reply, sent, tryAmount, isClaimed, kind },
    command:
      sent > 0
        ? `/tip @${posted.to} ${posted.amount} USDC${posted.note ? ` for ${posted.note}` : ''}`
        : command,
    slip: { ...posted, state: 'Waiting' },
  });
  // Someone who asked for less motion gets a still for each change instead of a running scene.
  $effect(() => {
    play();
    scene?.ask();
  });

  function follow() {
    const isNarrow = innerWidth < 768;
    // On a phone the words arrive from below, so the scene has to change sooner.
    const line = scrollY + (isNarrow ? innerHeight * 0.2 : 0);
    const tops = sections.map(({ offsetTop }) => offsetTop);
    let at = tops.findLastIndex((top) => top <= line);
    at = Math.max(0, at);
    const top = tops[at] ?? 0;
    const end = tops[at + 1] ?? top + sections[at]!.offsetHeight;
    place = Math.min(CHAPTERS.length - 0.01, at + Math.max(0, line - top) / (end - top));
    // A new chapter is seen from the front again.
    if (Math.round(place) !== faced) {
      faced = Math.round(place);
      turned = 0;
      scene?.turn(0);
    }
    if (place > 1.7 && place < 2.6 && !wasPutOut) {
      wasPutOut = true;
      isLampOn = false;
    }
    if (place > 2.9 || place < 1.4) {
      wasPutOut = false;
      isLampOn = true;
    }
    scene?.go(place);
    scene?.show(place < CHAPTERS.length - 0.05);
  }

  let isReady = $state(false);
  onMount(() => {
    const isStill = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let isGone = false;
    follow();
    // The words are already there. The set follows, and without WebGL it never does.
    void Promise.all([import('#lib/story/scene.ts'), document.fonts.ready])
      .then(([module]) => {
        if (isGone) return;
        scene = module.createScene(canvas, play, isStill);
        follow();
        isReady = true;
      })
      .catch(() => {});
    return () => {
      isGone = true;
      scene?.stop();
    };
  });

  // Dragging turns the desk. A press that doesn't move uses what is under it.
  let drag: { x: number; from: number; moved: number } | null = null;
  let turned = 0;
  let faced = 0;
  function press(event: PointerEvent) {
    drag = { x: event.clientX, from: turned, moved: 0 };
    canvas.setPointerCapture(event.pointerId);
  }
  function move({ clientX, clientY }: PointerEvent) {
    scene?.lean((clientX / innerWidth) * 2 - 1, (clientY / innerHeight) * 2 - 1);
    if (drag) {
      drag.moved = Math.max(drag.moved, Math.abs(clientX - drag.x));
      turned = Math.min(70, Math.max(-70, drag.from - (clientX - drag.x) * 0.25));
      scene?.turn(turned);
    } else canvas.style.cursor = scene?.find(clientX, clientY) ? 'pointer' : 'grab';
  }
  function release({ clientX, clientY }: PointerEvent) {
    const wasPress = drag && drag.moved < 5;
    drag = null;
    if (!wasPress) return;
    const thing = scene?.find(clientX, clientY);
    if (thing === 'lamp') isLampOn = !isLampOn;
    if (thing === 'jar') isClaimed = !isClaimed;
    if (thing === 'wall') take();
    if (thing === 'printer' && sent > 0) sent++;
  }
  const take = () => (taken = taken === LISTED.length ? 0 : taken + 1);
</script>

<svelte:window onscroll={follow} onresize={follow} />
<svelte:head>
  <title>{APP_NAME}: thank the people behind open source</title>
  <meta
    name="description"
    content="Commend lets you thank someone for a review, a fix or a patient answer with one GitHub comment, paid on Stellar."
  />
</svelte:head>

<div class="story" style:--ground={chapter.ground}>
  <a class="skip" href="#end">Skip the story</a>
  <header class="dark">
    <a class="name" href="#midnight">{APP_NAME}</a>
    <nav aria-label="Main">
      <a href={resolve('/[network=network]', { network: NETWORK })}>Board</a>
      <a href={resolve('/[network=network]/tip', { network: NETWORK })}>Tip someone</a>
      <a class="wide-only" href={resolve('/extension')}>Extension</a>
      <a class="wide-only" href={resolve('/security')}>Security</a>
    </nav>
  </header>

  <div class="set" style:background-color={CHAPTERS[0].ground}>
    <p class="wordmark" aria-hidden="true" style:opacity={Math.max(0, 1 - place * 2.6)}>
      {APP_NAME}
    </p>
    <canvas
      bind:this={canvas}
      class={{ isReady }}
      aria-hidden="true"
      onpointerdown={press}
      onpointermove={move}
      onpointerup={release}
      onpointercancel={() => (drag = null)}
    ></canvas>
  </div>

  <main>
    {#snippet midnight()}
      <h1>Somebody stayed up for your code.</h1>
      <p>
        {APP_NAME} lets you thank them with money, from the pull request itself, in one line. It's paid
        on Stellar.
      </p>
      <div class="row">
        <a class="button primary" href={resolve('/[network=network]', { network: NETWORK })}>
          Open the board
        </a>
        {#if data.isDemo}
          <a class="button" href={resolve('/[network=network]/practice', { network: NETWORK })}>
            Try a practice tip
          </a>
        {:else if data.install}
          <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- on GitHub -->
          <a class="button" href={data.install} target="_blank" rel="noopener">
            Add it to a repository
          </a>
        {/if}
      </div>
      <p class="small">Scroll for the story. Drag to look around the desk.</p>
    {/snippet}

    {#snippet caught()}
      <h2>Tunde isn't assigned to this.</h2>
      <p>
        There's no issue for it either. Tunde uses the library, was reading a stranger's pull
        request, and line 48 looked wrong.
      </p>
      <p>If the payment retries, everyone gets paid twice.</p>
    {/snippet}

    {#snippet thanks()}
      <h2>The fix ships. Tunde gets a thumbs-up.</h2>
      <p>
        Most reviews, bug reports and patient answers end this way. Nobody meant to be unkind. There
        was no easy way to do better.
      </p>
      <button class="button" type="button" onclick={() => (isLampOn = !isLampOn)}>
        {isLampOn ? 'Turn the lamp off' : 'Turn the lamp back on'}
      </button>
    {/snippet}

    {#snippet bounties()}
      <h2>A bounty would have missed it.</h2>
      <p>
        Bounties are good at work you can list and price before it's done. Nobody could list this,
        because nobody knew the bug was there.
      </p>
      <div class="row">
        <button class="button" type="button" onclick={take}>
          {taken === LISTED.length ? 'Pin them back up' : 'Take a listed issue'}
        </button>
        <p role="status">
          {taken === LISTED.length
            ? "All taken. Tunde's catch was never up there."
            : `${LISTED.length - taken} left on the wall`}
        </p>
      </div>
    {/snippet}

    {#snippet line()}
      <h2>So Mina writes one line.</h2>
      <p>
        Mina runs the project. {APP_NAME} checks that Tunde really took part in the thread, then moves
        the money from Mina's own wallet.
      </p>
      <form onsubmit={comment}>
        <TipLine bind:to bind:amount bind:note>
          <button class="button primary" type="submit" disabled={problem !== null}>Comment</button>
          {#if problem}<p class="fault" role="alert">{problem}</p>{/if}
        </TipLine>
      </form>
      <p class="small" role="status">
        {sent > 0 ? reply : 'Change the yellow parts. This is a rehearsal, so nothing is sent.'}
      </p>
    {/snippet}

    {#snippet limits()}
      <h2>It can't spend more than Mina said.</h2>
      <p>
        Mina signed once, for a budget, an end date and at most {PER_TIP} USDC a tip. A contract on Stellar
        keeps {APP_NAME} to it, and only Mina's wallet can change it.
      </p>
      <label for="try">Try a tip of <b>{tryAmount} USDC</b></label>
      <input id="try" type="range" min="1" max="20" bind:value={tryAmount} />
      <p role="status">
        {tryAmount > PER_TIP
          ? `Refused: that's over the limit of ${PER_TIP} USDC per tip.`
          : 'That fits, so it would go out.'}
      </p>
    {/snippet}

    {#snippet waiting()}
      <h2>No wallet yet? The tip waits.</h2>
      <p>
        The contract keeps it for the GitHub account @{posted.to}. They sign in, add a wallet, even
        an empty one, and it's theirs. If nobody claims it within 30 days, it goes back to Mina.
      </p>
      <div class="row">
        <button class="button" type="button" onclick={() => (isClaimed = !isClaimed)}>
          {isClaimed ? 'Put it back in the jar' : `Add @${posted.to}'s wallet`}
        </button>
        <p role="status">{isClaimed ? 'Paid.' : `Waiting for @${posted.to}.`}</p>
      </div>
    {/snippet}

    {#snippet everyone()}
      <h2>Same hour. Look who's up.</h2>
      <p>
        Open source is thousands of desks like this one. When good work gets noticed, whoever did it
        has a reason to come back.
      </p>
      <fieldset>
        <legend>Who keeps your project going?</legend>
        {#each KINDS as { id, name, lamp } (id)}
          <button
            type="button"
            aria-pressed={kind === id}
            style:--lamp={lamp}
            onclick={() => (kind = kind === id ? null : id)}
          >
            {name}
          </button>
        {/each}
      </fieldset>
      <p role="status">
        {KINDS.find(({ id }) => id === kind)?.says ??
          'All of them. Pick one to see its lamps. This is a picture, not a count.'}
      </p>
    {/snippet}

    {#each [midnight, caught, thanks, bounties, line, limits, waiting, everyone] as words, at (at)}
      <section id={CHAPTERS[at]!.id} bind:this={sections[at]}>
        <div
          class={['words', { dark: CHAPTERS[at]!.isNight }]}
          style:background-color={CHAPTERS[at]!.ground}
        >
          {@render words()}
        </div>
      </section>
    {/each}
  </main>

  <nav class="clock dark" aria-label="The story">
    <span class="time"><Digits value={chapter.time} size="small" /></span>
    <ol>
      {#each CHAPTERS as { id, name }, at (id)}
        <li style:--done={Math.min(1, Math.max(0, place - at + (at === 0 ? 0.4 : 0.4)))}>
          <a href="#{id}" aria-current={chapter.id === id ? 'step' : undefined}>
            <span>{name}</span>
          </a>
        </li>
      {/each}
    </ol>
  </nav>
</div>

<div class="end dark" id="end">
  <div class="inside">
    <h2>Tunde and Mina are made up. These tips aren't.</h2>
    {#if data.tips.length > 0}
      <Slips tips={data.tips.slice(0, 3)} network={NETWORK} />
    {:else}
      <p>No tips to show right now. The board has the rest.</p>
    {/if}
    <div class="facts">
      <p>
        These are on Stellar's testnet, so it's play money on a real ledger: every slip opens a
        receipt you can check. The contract hasn't been audited.
        {#if data.isMainnetOn}
          On mainnet the money is real, so start small.
        {:else}
          Real money isn't switched on here yet.
        {/if}
      </p>
      <div class="row">
        <a class="button primary" href={resolve('/[network=network]', { network: NETWORK })}>
          Open the board
        </a>
        <a class="button" href={resolve('/[network=network]/tip', { network: NETWORK })}>
          Tip someone
        </a>
      </div>
    </div>
    <footer>
      <a href={resolve('/extension')}>Browser extension</a>
      <a href={resolve('/security')}>Security</a>
      <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- on GitHub -->
      <a href="https://github.com/{REPOSITORY}" target="_blank" rel="noopener">Source code</a>
    </footer>
  </div>
</div>

<style>
  .story {
    --bar: 52px;
    --clock: 56px;
    background: var(--ground);
  }
  :global(html:has(.story)) {
    scroll-behavior: smooth;
  }
  @media (prefers-reduced-motion: reduce) {
    :global(html:has(.story)) {
      scroll-behavior: auto;
    }
  }
  .skip {
    position: fixed;
    z-index: 5;
    padding: 14px;
    background: var(--ball);
    color: var(--ink);
  }
  .skip:not(:focus) {
    clip-path: inset(50%);
  }
  header {
    position: fixed;
    z-index: 3;
    inset: 0 0 auto;
    display: flex;
    justify-content: space-between;
    align-items: center;
    height: var(--bar);
    padding: 0 16px;
    background: var(--black);
  }
  .name {
    font: 800 28px/1 var(--condensed);
    text-decoration: none;
  }
  header nav {
    display: flex;
    gap: 20px;
  }
  header nav a {
    display: grid;
    align-items: center;
    height: var(--bar);
    font-weight: 600;
    text-decoration: none;
  }
  header nav a:hover {
    box-shadow: inset 0 -4px 0 var(--ball);
  }
  .wide-only {
    display: none !important;
  }

  .set {
    position: fixed;
    inset: 0;
    overflow: hidden;
  }
  canvas {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    opacity: 0;
    transition: opacity 700ms ease-out;
    touch-action: pan-y;
    cursor: grab;
  }
  canvas:active {
    cursor: grabbing !important;
  }
  .isReady {
    opacity: 1;
  }
  .wordmark {
    position: absolute;
    top: calc(var(--bar) - 0.02em);
    left: 0;
    right: 0;
    color: var(--lilac);
    font: 900 32vw/0.8 var(--condensed);
    letter-spacing: -0.02em;
    text-align: center;
    white-space: nowrap;
    user-select: none;
  }

  main {
    position: relative;
    z-index: 1;
    pointer-events: none;
  }
  section {
    display: grid;
    align-items: end;
    height: 190vh;
    height: 190svh;
  }
  section:first-child {
    height: 150svh;
  }
  .words {
    position: sticky;
    bottom: calc(var(--clock) + 8px);
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 14px;
    justify-items: start;
    margin: 0 8px;
    padding: 16px 14px;
    border: var(--rule);
    color: var(--line);
    pointer-events: auto;
  }
  /* In view from the first moment, like everything on a first screen. */
  section:first-child {
    align-items: start;
  }
  section:first-child .words {
    top: auto;
    margin-top: calc(100svh - var(--clock) - 8px);
    translate: 0 -100%;
  }
  .words > * {
    max-width: 100%;
  }
  .words h1,
  .words h2 {
    font-size: 40px;
    line-height: 0.95;
  }
  .words p {
    max-width: 32em;
  }
  form {
    justify-self: stretch;
  }
  .small {
    overflow-wrap: anywhere;
  }
  input[type='range'] {
    justify-self: stretch;
    height: 44px;
    margin: 0;
    appearance: none;
    background: none;
    cursor: ew-resize;
  }
  input[type='range']::-webkit-slider-runnable-track {
    height: 8px;
    background: linear-gradient(90deg, var(--ink) 48%, #fff 48%);
    border: 2px solid var(--ink);
  }
  input[type='range']::-moz-range-track {
    height: 4px;
    background: linear-gradient(90deg, var(--ink) 48%, #fff 48%);
    border: 2px solid var(--ink);
  }
  input[type='range']::-webkit-slider-thumb {
    appearance: none;
    width: 34px;
    height: 34px;
    margin-top: -15px;
    border: 3px solid var(--ink);
    border-radius: 50%;
    background: var(--ball);
  }
  input[type='range']::-moz-range-thumb {
    width: 28px;
    height: 28px;
    border: 3px solid var(--ink);
    border-radius: 50%;
    background: var(--ball);
  }
  fieldset {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin: 0;
    padding: 0;
    border: 0;
  }
  legend {
    margin-bottom: 8px;
    padding: 0;
    font-weight: 600;
  }
  fieldset button {
    min-height: 44px;
    padding: 0 14px;
    border: 2px solid var(--lamp);
    border-radius: 6px;
    background: transparent;
    color: #fff;
    font: 600 16px/1 var(--text);
    cursor: pointer;
  }
  fieldset button:hover,
  fieldset [aria-pressed='true'] {
    background: var(--lamp);
    color: var(--ink);
  }

  .clock {
    position: fixed;
    z-index: 3;
    inset: auto 0 0;
    display: flex;
    gap: 14px;
    align-items: center;
    height: var(--clock);
    padding: 0 12px;
    background: var(--black);
  }
  .time {
    flex: none;
    min-width: 66px;
  }
  .clock ol {
    flex: 1;
    display: flex;
    gap: 4px;
    min-width: 0;
  }
  .clock li {
    flex: 1;
    min-width: 0;
  }
  .clock a {
    display: grid;
    align-content: center;
    height: var(--clock);
    text-decoration: none;
    white-space: nowrap;
  }
  .clock a::before {
    content: '';
    height: 6px;
    background: linear-gradient(var(--ball) 0 0) left / calc(var(--done) * 100%) 100% no-repeat
      #4a4a50;
  }
  .clock a:hover::before {
    background-color: #8a8a92;
  }
  .clock a span {
    position: absolute;
    clip-path: inset(50%);
  }

  .end {
    position: relative;
    z-index: 4;
    background: var(--black);
  }
  .inside {
    display: grid;
    gap: 32px;
    max-width: 1280px;
    margin: 0 auto;
    padding: 56px 16px 32px;
  }
  .end h2 {
    max-width: 16em;
    font-size: 40px;
  }
  .facts {
    display: grid;
    gap: 20px;
    justify-items: start;
    max-width: 44em;
  }
  footer {
    display: flex;
    flex-wrap: wrap;
    gap: 8px 28px;
    padding-top: 20px;
    border-top: 1px solid #4a4a50;
  }
  footer a {
    padding: 10px 0;
  }

  @media (min-width: 768px) {
    .story {
      --bar: 60px;
    }
    header {
      padding: 0 32px;
    }
    header nav {
      gap: 32px;
    }
    .wide-only {
      display: grid !important;
    }
    .wordmark {
      font-size: 31.5vw;
    }
    section {
      align-items: start;
      padding-left: max(32px, 5vw);
    }
    .words,
    section:first-child .words {
      top: 50vh;
      bottom: auto;
      gap: 18px;
      width: min(460px, 38vw);
      margin: 0;
      padding: 28px;
      translate: 0 -50%;
    }
    section:first-child .words {
      top: calc(100vh - var(--clock) - 12px);
      margin-top: calc(100vh - var(--clock) - 12px);
      translate: 0 -100%;
    }
    .words h1,
    .words h2 {
      font-size: clamp(44px, 4.6vw, 72px);
    }
    .words p {
      font-size: 18px;
    }
    .words .small {
      font-size: 16px;
    }
    .clock {
      gap: 24px;
      padding: 0 32px;
    }
    .time {
      min-width: 90px;
    }
    .clock ol {
      gap: 10px;
    }
    .clock a {
      gap: 7px;
    }
    .clock a span {
      position: static;
      clip-path: none;
      overflow: hidden;
      font-size: 14px;
      line-height: 1.2;
      text-overflow: ellipsis;
    }
    .clock [aria-current] span {
      font-weight: 700;
    }
    .inside {
      padding: 96px 32px 40px;
    }
    .end h2 {
      font-size: 64px;
    }
  }
</style>
