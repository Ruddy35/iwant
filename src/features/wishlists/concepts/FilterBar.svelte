<script lang="ts">
  import Icon from '../../../shared/Icon.svelte';
  import type { WishFilter } from '../../../shared/types.ts';
  import type { WishlistViewProps } from './types.ts';

  const filters: { id: WishFilter; title: string }[] = [
    { id: 'all', title: 'Все' },
    { id: 'free', title: 'Свободные' },
    { id: 'reserved', title: 'В брони' },
  ];

  let { list, filter, onFilter, onHistory }: Pick<WishlistViewProps, 'list' | 'filter' | 'onFilter' | 'onHistory'> = $props();
</script>

<div class="concept-tools">
  {#if list.wishes.length}
    <div class="filters" aria-label="Фильтр желаний">
      {#each filters as option}
        <button class:current={filter === option.id} aria-pressed={filter === option.id}
          onclick={() => onFilter(option.id)}>{option.title}</button>
      {/each}
    </div>
  {/if}
  {#if list.editable}
    <button class="button outline history-button" onclick={onHistory}><Icon name="lists" size={17} /> История</button>
  {/if}
</div>
