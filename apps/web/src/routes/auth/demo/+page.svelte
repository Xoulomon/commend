<script lang="ts">
  import { page } from '$app/state';
  import Avatar from '#lib/ui/Avatar.svelte';
  import Frame from '#lib/ui/Frame.svelte';
  let { data } = $props();

  const people = [
    { login: 'mina', about: 'Maintainer. Has open Tabs, so can tip from a comment.' },
    {
      login: 'tunde',
      about: 'Wrote the pull request. Has a linked wallet, so is paid at once.',
    },
    { login: 'ada', about: 'Reviewed it. Has a linked wallet too.' },
    { login: 'kofi', about: 'Reviewed it, and has never used Stellar. Has a tip waiting.' },
    { login: 'sam', about: 'Commented once. Has a funded wallet and no Tab yet.' },
  ];
</script>

<svelte:head><title>Sign in to the demo</title></svelte:head>

<Frame network="testnet" user={data.user} isMainnetOn={data.isMainnetOn} isDemo={data.isDemo}>
  <div class="section stack">
    <h1>Choose a sample person</h1>
    <p class="lead prose">
      The live site signs you in with GitHub. This demo has five made-up people instead. Their
      wallets and payments on the Stellar testnet are real.
    </p>
  </div>
  <form method="POST" action={page.url.pathname}>
    <input type="hidden" name="to" value={data.to} />
    {#each people as { login, about } (login)}
      <button name="login" value={login}>
        <Avatar {login} size={44} />
        <b>{login}</b>
        <span>{about}</span>
      </button>
    {/each}
  </form>
</Frame>

<style>
  form {
    display: grid;
  }
  button {
    display: grid;
    grid-template-columns: 44px 1fr;
    gap: 0 16px;
    align-items: center;
    padding: 16px var(--pad);
    border: 0;
    border-bottom: var(--rule);
    background: none;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  button:hover {
    background: var(--line);
    color: var(--on-line);
  }
  b {
    font: 800 28px/1 var(--condensed);
  }
  span {
    grid-column: 2;
  }
  @media (min-width: 768px) {
    button {
      grid-template-columns: 44px 160px 1fr;
    }
    span {
      grid-column: 3;
    }
  }
</style>
