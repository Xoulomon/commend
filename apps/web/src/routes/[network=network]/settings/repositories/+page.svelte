<script lang="ts">
  import { invalidateAll } from '$app/navigation';
  import { resolve } from '$app/paths';
  import Status from '#lib/ui/Status.svelte';
  import Repo from './Repo.svelte';
  let { data } = $props();
</script>

<svelte:head><title>Repositories</title></svelte:head>

<div class="section stack">
  <h1>Repositories</h1>
  {#if data.problem === 'github'}
    <Status tone="fault">GitHub didn't answer, so we can't list your repositories.</Status>
    <button class="button" type="button" onclick={() => invalidateAll()}>Try again</button>
  {:else if data.problem === 'sign-in'}
    <p class="lead">GitHub wants you to sign in again before it lists your repositories.</p>
    <!-- eslint-disable svelte/no-navigation-without-resolve -- a server redirect -->
    <a
      class="button primary"
      data-sveltekit-reload
      href="{resolve('/auth/github')}?to=/{data.network}/settings/repositories"
    >
      Sign in with GitHub
    </a>
  {:else if data.repos.length === 0}
    <p class="lead">You don't run any repositories that have Commend.</p>
  {:else}
    <p class="lead">
      Choose which network a repository's <code>/tip</code> comments use, and the currency when none is
      written.
    </p>
  {/if}
  {#if data.install && !data.problem}
    <a class="button" href={data.install} target="_blank" rel="noopener">
      Add Commend to a repository
    </a>
    <!-- eslint-enable svelte/no-navigation-without-resolve -->
  {/if}
</div>
{#each data.repos as repo (repo.id)}
  <Repo {repo} networks={data.networks} />
{/each}
