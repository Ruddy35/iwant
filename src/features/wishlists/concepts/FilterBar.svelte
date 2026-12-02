<script lang="ts">
  import type { WishFilter } from '../../../shared/types.ts';
  import { brut } from '../wish-presentation.ts';
  import type { WishlistViewProps } from './types.ts';

  let { list, reserved, filter, onFilter }: Pick<WishlistViewProps, 'list' | 'filter' | 'onFilter'> & { reserved: number } = $props();
  const tabs: { id: WishFilter; label: string; count: number }[] = $derived([
    { id: 'all', label: 'Все', count: list.wishes.length },
    { id: 'free', label: 'Свободные', count: list.wishes.length - reserved },
    { id: 'reserved', label: 'В брони', count: reserved },
  ]);
</script>

<div class="tabs" role="group" aria-label="Фильтр желаний">
  {#each tabs as tab (tab.id)}
    <button type="button" class="tab" aria-label={tab.label} aria-describedby={'count-' + tab.id} aria-pressed={filter === tab.id}
      onclick={() => onFilter(tab.id)}>{tab.label} <span class="count" id={'count-' + tab.id}>{$brut ? String(tab.count).padStart(2, '0') : tab.count}</span></button>
  {/each}
</div>
