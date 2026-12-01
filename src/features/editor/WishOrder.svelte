<script lang="ts">
  import { tick } from 'svelte';
  import Icon from '../../shared/Icon.svelte';
  import type { Wish } from '../../shared/types.ts';

  let { wishes = $bindable() }: { wishes: Wish[] } = $props();
  let announcement = $state('');

  async function move(index: number, direction: -1 | 1, button: HTMLButtonElement) {
    const next = index + direction;
    if (next < 0 || next >= wishes.length) return;
    const reordered = wishes.slice();
    [reordered[index], reordered[next]] = [reordered[next], reordered[index]];
    wishes = reordered;
    announcement = `«${wishes[next].title}» теперь на месте ${next + 1} из ${wishes.length}.`;
    await tick();
    // Moving a keyed row can drop focus. At an edge only the opposite direction is available.
    const target = button.disabled ? button.closest('li')?.querySelector<HTMLButtonElement>('button:enabled') : button;
    target?.focus();
  }
</script>

<ol class="gift-order" aria-label="Подарки">
  {#each wishes as wish, index (wish.id)}
    <li>
      <span class="position">{index + 1}.</span>
      <span class="gift-title">{wish.title}</span>
      <button type="button" class="button outline up" aria-label={`Поднять «${wish.title}»`}
        disabled={index === 0} onclick={(event) => move(index, -1, event.currentTarget)}>
        <Icon name="chevron" size={18} />
      </button>
      <button type="button" class="button outline down" aria-label={`Опустить «${wish.title}»`}
        disabled={index === wishes.length - 1} onclick={(event) => move(index, 1, event.currentTarget)}>
        <Icon name="chevron" size={18} />
      </button>
    </li>
  {/each}
</ol>
<span class="announcement" role="status">{announcement}</span>

<style>
  .gift-order { margin: 0; padding: 0; }
  .gift-order li {
    display: grid;
    grid-template-columns: max-content minmax(0, 1fr) auto auto;
    align-items: center;
    gap: 6px;
    padding-block: 7px;
    border-bottom: var(--bw) solid var(--line);
  }
  .position { min-width: 2ch; color: var(--muted); font-variant-numeric: tabular-nums; }
  .gift-title { overflow-wrap: anywhere; font-weight: 600; }
  .gift-order .button { width: 44px; padding: 0; }
  .gift-order .button:disabled { opacity: .35; cursor: default; }
  .up :global(svg) { transform: rotate(-90deg); }
  .down :global(svg) { transform: rotate(90deg); }
  .announcement { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
</style>
