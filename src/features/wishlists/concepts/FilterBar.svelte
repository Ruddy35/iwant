<script lang="ts">
  import type { WishFilter } from '../../../shared/types.ts';
  import type { WishlistViewProps } from './types.ts';

  let { list, reserved, filter, onFilter }: Pick<WishlistViewProps, 'list' | 'filter' | 'onFilter'> & { reserved: number } = $props();
  const filters: { id: WishFilter; title: string; count: number }[] = $derived([
    { id: 'all', title: 'Все', count: list.wishes.length },
    { id: 'free', title: 'Свободные', count: list.wishes.length - reserved },
    { id: 'reserved', title: 'В брони', count: reserved },
  ]);
</script>

<div class="filters" role="group" aria-label="Фильтр желаний">
  {#each filters as option (option.id)}
    <button aria-label={option.title} aria-describedby={`wish-count-${option.id}`} aria-pressed={filter === option.id} onclick={() => onFilter(option.id)}>
      {option.title} <span id={`wish-count-${option.id}`}>{option.count}</span>
    </button>
  {/each}
</div>
