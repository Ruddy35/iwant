<script lang="ts">
  import Icon from '../../../shared/Icon.svelte';
  import type { WishlistViewProps } from './types.ts';

  let { list, filter, onFilter, onOpen, onExample, showAdd = true }:
    Pick<WishlistViewProps, 'list' | 'filter' | 'onFilter' | 'onOpen' | 'onExample'> & { showAdd?: boolean } = $props();
</script>

<div class="empty">
  <Icon name="gift" size={30} />
  <h3>{filter === 'reserved' ? 'Пока без брони' : filter === 'free' ? 'Свободных желаний нет' : 'В списке пока пусто'}</h3>
  {#if filter !== 'all'}
    <button class="text-button" onclick={() => onFilter('all')}>Все желания</button>
  {:else if list.editable && showAdd}
    <button class="button outline" onclick={() => onOpen('wish')}><Icon name="plus" size={18} /> Добавить первое желание</button>
  {:else if list.demo && onExample}
    <button class="button outline" onclick={onExample}>Пример с подарками</button>
  {/if}
</div>
