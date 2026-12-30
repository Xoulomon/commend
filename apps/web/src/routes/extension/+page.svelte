<script lang="ts">
  import { resolve } from '$app/paths';
  import CopyButton from '#lib/ui/CopyButton.svelte';
  import type { ReleaseFile } from '#lib/server/release.ts';

  let { data } = $props();
  const { release } = $derived(data);
</script>

<svelte:head><title>Install the browser extension</title></svelte:head>

{#snippet download(file: ReleaseFile, browser: string)}
  <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- a file on GitHub -->
  <a class="button primary" href={file.url}>Download for {browser}</a>
  <p class="small">
    SHA-256 <CopyButton text={file.checksum} what="the checksum for {browser}" />
    <code class="sum">{file.checksum}</code>
  </p>
{/snippet}

<div class="section stack">
  <h1>Tip from GitHub's own pages</h1>
  <p class="lead">
    The extension puts a Tip button beside the people on an issue or a pull request. Press it,
    choose an amount, and it posts the <code>/tip</code> comment as you.
  </p>
  <p class="prose">
    It can't sign with your wallet or change your limits. {#if release}It isn't in the browser
      stores yet, so you load it by hand, which takes about two minutes.{/if}
  </p>
  {#if data.isDemo}
    <p class="prose">
      <b>The extension needs real GitHub, so it works with the live site and not with this demo.</b>
    </p>
  {/if}
  {#if data.isUnknown}
    <p class="fault">GitHub isn't answering, so we can't show the download. Try again later.</p>
  {:else if !release}
    <p>
      <b>The extension isn't available yet.</b> Until then, write the <code>/tip</code> comment yourself.
    </p>
  {/if}
</div>

{#if release}
  <div class="browsers">
    <section class="section stack">
      <h2>Chrome, Brave and Edge</h2>
      {@render download(release.chrome, 'Chrome')}
      <ol>
        <li>
          Download the file and unzip it. Keep the folder: the browser reads it at every start.
        </li>
        <li>
          Open <code>chrome://extensions</code>
          <CopyButton text="chrome://extensions" what="the address" />
          by pasting it into the address bar. Brave and Edge understand it too.
        </li>
        <li>Turn on <b>Developer mode</b>. In Chrome it is at the top right.</li>
        <li>
          Press <b>Load unpacked</b> and choose the unzipped folder, the one that has
          <code>manifest.json</code> in it.
        </li>
        <li>Press the puzzle piece in the toolbar, then the pin beside Commend.</li>
      </ol>
    </section>
    <section class="section stack">
      <h2>Firefox 128 or later</h2>
      {@render download(release.firefox, 'Firefox')}
      <ol>
        <li>Download the file. Leave it zipped.</li>
        <li>
          Open <code>about:debugging#/runtime/this-firefox</code>
          <CopyButton text="about:debugging#/runtime/this-firefox" what="the address" />
          by pasting it into the address bar.
        </li>
        <li>Press <b>Load Temporary Add-on</b> and choose the zip file.</li>
        <li>
          If no Tip buttons appear, press the puzzle piece, then the gear beside Commend, and allow
          it on github.com.
        </li>
      </ol>
      <p class="prose">
        Firefox removes it when you close the browser. Load the same file again to get it back.
      </p>
    </section>
  </div>

  <div class="section stack">
    <h2>Then connect it</h2>
    <p class="prose">
      Connecting lasts 7 days, or until you close the browser. After that, open an issue or pull
      request where Commend is installed and press Tip.
    </p>
    <a class="button" href={resolve('/extension/connect')} target="_blank" rel="noopener">
      Connect the extension
    </a>
    <p>
      <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- GitHub -->
      <a href={release.page} target="_blank" rel="noopener">
        Release notes and all files on GitHub
      </a>
    </p>
  </div>
{/if}

<style>
  .browsers > * + * {
    border-top: var(--rule);
  }
  @media (min-width: 1024px) {
    .browsers {
      display: grid;
      grid-template-columns: 1fr 1fr;
    }
    .browsers > * + * {
      border-top: 0;
      border-left: var(--rule);
    }
  }
  /* Steps are numbered like sets on a board. */
  ol {
    counter-reset: step;
    display: grid;
    justify-self: stretch;
  }
  li {
    counter-increment: step;
    position: relative;
    min-height: 60px;
    padding: 12px 0 12px 52px;
    border-top: 1px solid var(--line);
  }
  li::before {
    content: counter(step);
    position: absolute;
    left: 0;
    top: 12px;
    width: 32px;
    border-radius: 3px;
    background: var(--tile);
    color: #fff;
    font: 800 28px/36px var(--condensed);
    text-align: center;
  }
  .sum {
    display: block;
  }
</style>
