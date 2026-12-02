<script lang="ts">
  import type { WishlistViewProps } from './types.ts';

  let { list, filter, onFilter }: Pick<WishlistViewProps, 'list' | 'filter' | 'onFilter'> = $props();
</script>

<div class="empty">
  {#if !list.wishes.length}
    <h2 class="title title--md">Список пока пуст</h2>
    <p>{list.editable ? 'Добавь первое желание — по ссылке на товар или просто названием.' : 'Загляни позже — сюда добавят желания.'}</p>
  {:else}
    <h2 class="title title--md">Здесь пусто</h2>
    {#if filter === 'reserved'}
      <p>{list.editable ? 'Пока никто не забронировал подарки из этого списка.' : 'Пока ничего не забронировано.'}</p>
    {:else}
      <p>{list.editable ? 'Все желания уже в брони.' : 'Все подарки уже выбрали.'}</p>
    {/if}
    <button type="button" class="btn btn--text" onclick={() => onFilter('all')}>Показать все</button>
  {/if}
</div>
