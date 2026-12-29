<script lang="ts">
  import { onMount } from 'svelte';
  import { resolve } from '$app/paths';
  import {
    CONNECT_PATH,
    type Connection,
    type ExtensionMessage,
    type PageMessage,
  } from '@commend/core/extension';
  import { post } from '#lib/api.ts';
  import Status from '#lib/ui/Status.svelte';

  let { data } = $props();
  type Step = 'looking' | 'missing' | 'found' | 'connecting' | 'connected';
  let step = $state<Step>('looking');
  let problem = $state<string | null>(null);

  const say = (message: PageMessage) => window.postMessage(message, location.origin);
  const signIn = `${resolve('/auth/github')}?to=${encodeURIComponent(CONNECT_PATH)}`;

  onMount(() => {
    say({ to: 'commend-extension', type: 'hello' });
    const giveUp = setTimeout(() => {
      if (step === 'looking') step = 'missing';
    }, 1500);
    return () => clearTimeout(giveUp);
  });

  function hear(event: MessageEvent<unknown>) {
    if (event.source !== window || event.origin !== location.origin) return;
    const message = event.data as ExtensionMessage | null;
    if (message?.to !== 'commend-page') return;
    if (message.type === 'ready' && (step === 'looking' || step === 'missing')) step = 'found';
    if (message.type === 'connected' && step === 'connecting') step = 'connected';
    if (message.type === 'failed') {
      step = 'found';
      problem = "The extension couldn't save the connection. Try again.";
    }
  }

  async function connect() {
    step = 'connecting';
    problem = null;
    try {
      const connection = await post<Connection>('/api/extension/token', {});
      say({ to: 'commend-extension', type: 'connect', connection });
    } catch (error) {
      step = 'found';
      problem = (error as Error).message;
    }
  }
</script>

<svelte:head><title>Connect the extension</title></svelte:head>
<svelte:window onmessage={hear} />

<div class="section stack">
  <h1>Connect the extension</h1>
  {#if data.isDemo}
    <p class="lead">
      The extension posts comments on real GitHub, so it works with the live site and not with this
      demo.
    </p>
  {:else if !data.canPost}
    <p class="lead">Sign in first, so that the extension can post as you.</p>
    <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- a server redirect -->
    <a class="button primary" href={signIn} data-sveltekit-reload>Sign in with GitHub</a>
  {:else if step === 'connected'}
    <Status>Connected. Go back to GitHub and press Tip.</Status>
  {:else}
    <p class="lead">
      The extension will be able to post tips and read your limits as @{data.user!.login} for 7 days.
      It can't sign with your wallet or change your limits.
    </p>
    {#if step === 'looking'}
      <Status tone="working">Looking for the extension</Status>
    {:else if step === 'missing'}
      <Status>We can't find the extension. Install it, then check again.</Status>
      <div class="row">
        <a class="button primary" href={resolve('/extension')} target="_blank" rel="noopener">
          Install it
        </a>
        <button class="button" type="button" onclick={() => location.reload()}>Check again</button>
      </div>
    {:else}
      <button
        class="button primary"
        type="button"
        disabled={step === 'connecting'}
        aria-busy={step === 'connecting'}
        onclick={connect}
      >
        Connect extension
      </button>
    {/if}
    {#if problem}<Status tone="fault">{problem}</Status>{/if}
  {/if}
</div>
