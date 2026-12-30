<script lang="ts">
  import type { Board, BoardRow } from '@commend/core/boards';
  import { figuresOf } from '../figures.ts';
  import Digits from './Digits.svelte';
  /** The four figures of one repository or person, over all time. */
  let { line, board, title }: { line: BoardRow; board: Board; title: string } = $props();
</script>

<section class="dark" aria-label={title}>
  <h2>{title}</h2>
  <dl>
    {#each figuresOf(line, board) as { sort, label, text } (sort)}
      <div>
        <dt>{label}</dt>
        <dd><Digits value={text} /></dd>
      </div>
    {/each}
  </dl>
</section>

<style>
  section {
    padding: 16px 12px;
    background: var(--board);
    color: #fff;
  }
  h2 {
    font-size: 20px;
  }
  dl {
    display: flex;
    flex-wrap: wrap;
    gap: 16px 28px;
    margin-top: 16px;
  }
  div {
    display: flex;
    flex-direction: column-reverse;
    justify-content: flex-end;
    gap: 6px;
  }
  @media (min-width: 768px) {
    section {
      padding: 20px 24px 24px;
    }
    h2 {
      font-size: 28px;
    }
    dl {
      gap: 20px 44px;
    }
  }
</style>
