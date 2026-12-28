<script lang="ts">
  import { resolve } from '$app/paths';
  import { page } from '$app/state';

  let { data, children } = $props();
  const { network } = $derived(data);
  const pages = $derived([
    {
      id: '/sending',
      name: 'Sending limits',
      href: resolve('/[network=network]/settings/sending', { network }),
    },
    {
      id: '/receiving',
      name: 'Receiving',
      href: resolve('/[network=network]/settings/receiving', { network }),
    },
    {
      id: '/repositories',
      name: 'Repositories',
      href: resolve('/[network=network]/settings/repositories', { network }),
    },
    {
      id: '/account',
      name: 'Account',
      href: resolve('/[network=network]/settings/account', { network }),
    },
  ]);
  const signIn = $derived(`${resolve('/auth/github')}?to=${encodeURIComponent(page.url.pathname)}`);
</script>

<svelte:head>
  {#if !data.user}<title>Sign in</title>{/if}
</svelte:head>

<div class="settings">
  <nav aria-label="Settings">
    {#each pages as { id, name, href } (id)}
      <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved above -->
      <a {href} aria-current={page.url.pathname.endsWith(id) ? 'page' : undefined}>{name}</a>
    {/each}
  </nav>
  <div class="content">
    {#if data.user}
      {@render children()}
    {:else}
      <div class="section stack">
        <h1>Sign in to see your settings</h1>
        <p class="lead">
          Limits and wallets belong to a GitHub account, because that is who gets tipped.
        </p>
        <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- a server redirect -->
        <a class="button primary" href={signIn} data-sveltekit-reload>Sign in with GitHub</a>
      </div>
    {/if}
  </div>
</div>

<style>
  nav {
    display: grid;
    grid-template-columns: 1fr 1fr;
    border-bottom: var(--painted);
  }
  nav a {
    display: flex;
    align-items: center;
    min-height: 48px;
    padding: 8px var(--pad);
    font-weight: 600;
    text-decoration: none;
  }
  nav a:nth-child(odd) {
    border-right: 1px solid var(--line);
  }
  nav a:nth-child(n + 3) {
    border-top: 1px solid var(--line);
  }
  nav a:hover {
    text-decoration: underline;
    text-decoration-thickness: 2px;
  }
  nav [aria-current] {
    background: var(--line);
    color: var(--court-deep);
  }
  .content > :global(* + *) {
    border-top: var(--painted);
  }
  @media (min-width: 1024px) {
    .settings {
      display: grid;
      grid-template-columns: 1fr 4fr;
      min-height: calc(100vh - 100px);
    }
    nav {
      display: block;
      border-right: var(--painted);
      border-bottom: 0;
    }
    nav a,
    nav a:nth-child(n) {
      min-height: 56px;
      border: 0;
      border-bottom: 1px solid var(--line);
    }
    .content {
      min-width: 0;
    }
  }
</style>
