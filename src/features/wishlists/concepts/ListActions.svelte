<script lang="ts">
  import Icon from '../../../shared/Icon.svelte';
  import type { WishlistViewProps } from './types.ts';

  let { list, onOpen, onHistory }: Pick<WishlistViewProps, 'list' | 'onOpen' | 'onHistory'> = $props();
</script>

<div class="list-actions" class:owner={list.editable} class:has-order={list.editable && list.wishes.length > 1}>
  <button class="button outline share-list" onclick={() => onOpen('share')}><Icon name="share" size={17} /> Поделиться</button>
  {#if list.editable}
    <button class="button edit-list" aria-label="Редактировать список" onclick={() => onOpen('list', list)}>Изменить</button>
    {#if list.wishes.length > 1}
      <button class="button order-list" onclick={() => onOpen('order', list)}>Порядок подарков</button>
    {/if}
    <button class="button history-button" onclick={onHistory}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 6v6l4 2" /></svg> История
    </button>
  {/if}
</div>
