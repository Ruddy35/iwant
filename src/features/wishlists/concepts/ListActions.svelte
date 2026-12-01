<script lang="ts">
  import Icon from '../../../shared/Icon.svelte';
  import type { WishlistViewProps } from './types.ts';

  let { list, action, onCopyDemo, onOpen }: Pick<WishlistViewProps, 'list' | 'action' | 'onCopyDemo' | 'onOpen'> = $props();
</script>

<div class="list-actions">
  {#if list.editable}
    <button class="button primary" onclick={() => onOpen('wish')}><Icon name="plus" size={18} /> Добавить желание</button>
  {:else if list.demo}
    <button class="button primary" onclick={onCopyDemo} disabled={Boolean(action)}><Icon name="copy" size={17} /> Скопировать себе</button>
  {/if}
  <button class="button outline share-list" aria-label="Поделиться" title="Поделиться" onclick={() => onOpen('share')}><Icon name="share" size={17} /><span>Поделиться</span></button>
  {#if list.editable}
    <button class="button outline edit-list" aria-label="Редактировать список" onclick={() => onOpen('list', list)}><Icon name="edit" size={18} /></button>
  {/if}
</div>
