<script lang="ts">
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import { APP_NAME } from '@commend/core/app';
  import type { NetworkName } from '@commend/core/networks';
  import type { Snippet } from 'svelte';
  import Avatar from './Avatar.svelte';
  import NetworkSwitch from './NetworkSwitch.svelte';

  /** The top strip and the court around every page. */
  let {
    network,
    user,
    isMainnetOn,
    isDemo,
    children,
  }: {
    network: NetworkName;
    user: { login: string; avatarUrl: string | null } | null;
    isMainnetOn: boolean;
    isDemo: boolean;
    children: Snippet;
  } = $props();

  /** The same page on the other court, unless it is about one tip, person or repository. */
  function onNetwork(name: NetworkName): string {
    const { id } = page.route;
    const [, , ...rest] = page.url.pathname.split('/');
    const isShared = id?.startsWith('/[network=network]') && !id.slice(18).includes('[');
    return resolve(`/${name}${isShared && rest.length ? `/${rest.join('/')}` : ''}` as '/');
  }
  const signIn = $derived(
    `${resolve('/auth/github')}?to=${encodeURIComponent(page.url.pathname + page.url.search)}`,
  );
  const is = (path: string) => (page.url.pathname.startsWith(path) ? 'page' : undefined);
</script>

<div class="ground" data-court={network === 'mainnet' ? 'grass' : 'clay'}>
  <a class="skip" href="#main">Skip to the page</a>
  <header>
    <a class="name" href={resolve('/[network=network]', { network })}>{APP_NAME}</a>
    <nav aria-label="Main">
      <a
        href={resolve('/[network=network]', { network })}
        aria-current={page.url.pathname === `/${network}` ? 'page' : undefined}
      >
        Board
      </a>
      <a
        href={resolve('/[network=network]/tip', { network })}
        aria-current={page.url.pathname === `/${network}/tip` ? 'page' : undefined}
      >
        Tip someone
      </a>
      {#if isDemo}
        <a
          href={resolve('/[network=network]/practice', { network: 'testnet' })}
          aria-current={is('/testnet/practice')}
        >
          Practice
        </a>
      {/if}
      {#if user}
        <a
          href={resolve('/[network=network]/settings/sending', { network })}
          aria-current={is(`/${network}/settings`)}
        >
          <Avatar login={user.login} url={user.avatarUrl} size={24} /> Settings
        </a>
      {:else}
        <!-- A server route that redirects, so not a page to load in place. -->
        <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
        <a href={signIn} data-sveltekit-reload>
          <span>Sign in <span class="with">with GitHub</span></span>
        </a>
      {/if}
    </nav>
    <div class="switch">
      <NetworkSwitch
        current={network}
        hrefs={{
          testnet: onNetwork('testnet'),
          mainnet: isMainnetOn ? onNetwork('mainnet') : null,
        }}
      />
    </div>
  </header>
  <main id="main" class="court">{@render children()}</main>
</div>

<style>
  header {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 4px 12px;
    align-items: center;
    padding: 10px 12px 0;
    background: var(--court-deep);
  }
  .name {
    font: 800 28px/1 var(--condensed);
    text-decoration: none;
  }
  header nav {
    grid-column: 1 / -1;
    grid-row: 2;
    display: flex;
    flex-wrap: wrap;
    column-gap: 18px;
  }
  nav a {
    display: flex;
    gap: 8px;
    align-items: center;
    min-height: 44px;
    border-bottom: 3px solid transparent;
    font-weight: 600;
    text-decoration: none;
    white-space: nowrap;
  }
  nav a:hover {
    text-decoration: underline;
    text-decoration-thickness: 2px;
  }
  nav [aria-current] {
    border-color: var(--line);
  }
  @media (max-width: 767px) {
    .with {
      display: none;
    }
  }
  .skip {
    position: absolute;
    z-index: 1;
    padding: 12px;
    background: var(--ball);
    color: var(--ink);
  }
  .skip:not(:focus) {
    clip-path: inset(50%);
  }
  @media (min-width: 768px) {
    header {
      grid-template-columns: auto 1fr auto;
      column-gap: 32px;
      min-height: 64px;
      padding: 0 24px;
    }
    header nav {
      grid-column: 2;
      grid-row: 1;
      column-gap: 24px;
      align-self: stretch;
    }
    nav a {
      min-height: 64px;
      border-top: 3px solid transparent;
    }
  }
  @media (min-width: 768px) and (max-width: 1099px) {
    header {
      column-gap: 20px;
    }
    header nav {
      column-gap: 16px;
      flex-wrap: nowrap;
      font-size: 14px;
    }
  }
</style>
