<script lang="ts">
  import Icon from '../../../shared/Icon.svelte';
  import type { Wish } from '../../../shared/types.ts';
  import type { WishlistViewProps } from './types.ts';

  let { list, wish, action, onOpen, onOutbound }:
    Pick<WishlistViewProps, 'list' | 'action' | 'onOpen' | 'onOutbound'> & { wish: Wish } = $props();
</script>

{#if wish.url || list.editable || (!list.demo && (!wish.reserved || wish.mine))}
  <div class="wish-actions">
    {#if wish.url}
      <a class="button outline" href={wish.url} target="_blank" rel="noopener noreferrer"
        onclick={event => onOutbound(event, wish)}><Icon name="link" size={16} /> Открыть</a>
    {/if}
    {#if list.editable}
      <button class="button outline card-edit" aria-label={`Редактировать «${wish.title}»`}
        onclick={() => onOpen('wish', wish)}><Icon name="edit" size={17} /></button>
    {:else if !list.demo && (!wish.reserved || wish.mine)}
      <button class="button reserve-button" disabled={Boolean(action)}
        onclick={() => onOpen('reserve', wish)}>{wish.mine ? 'Снять бронь' : 'Забронировать'}</button>
    {/if}
  </div>
{/if}
