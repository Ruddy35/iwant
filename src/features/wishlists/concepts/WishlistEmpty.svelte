<script lang="ts">
  import type { WishlistViewProps } from './types.ts';
  let { list, filter, onFilter, onExample }: Pick<WishlistViewProps, 'list' | 'filter' | 'onFilter' | 'onExample'> = $props();
</script>

<div class="empty">
  <h2>{filter === 'reserved' ? 'Пока без брони' : filter === 'free' ? 'Свободных желаний нет' : 'В списке пока пусто'}</h2>
  {#if filter !== 'all'}
    <button class="text-button" onclick={() => onFilter('all')}>Все желания</button>
  {:else if list.editable}
    <p>Добавь первое желание по ссылке на товар или просто введи название.</p>
  {:else if list.demo && onExample}
    <button class="button outline" onclick={onExample}>Пример с подарками</button>
  {:else}
    <p>Загляни позже, когда здесь появятся желания.</p>
  {/if}
</div>
