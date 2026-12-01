<script lang="ts">
  import Icon from '../../../shared/Icon.svelte';
  import type { Wish } from '../../../shared/types.ts';
  import type { WishlistViewProps } from './types.ts';

  let { list, wish, action, onOpen, onOutbound }: Pick<WishlistViewProps, 'list' | 'action' | 'onOpen' | 'onOutbound'> & { wish: Wish } = $props();
</script>

{#if list.editable}
  <button class="card-icon card-edit" aria-label={`Редактировать «${wish.title}»`} onclick={() => onOpen('wish', wish)}><Icon name="edit" size={17} /></button>
{/if}
{#if wish.url}
  <a class="card-icon card-link" aria-label="Открыть" title="Открыть в магазине" href={wish.url} target="_blank" rel="noopener noreferrer" onclick={event => onOutbound(event, wish)}><Icon name="link" size={16} /></a>
{/if}
{#if !list.editable && !list.demo && (!wish.reserved || wish.mine)}
  <button class="button reserve-button" class:primary={!wish.mine} class:outline={wish.mine} disabled={Boolean(action)} onclick={() => onOpen('reserve', wish)}>
    {wish.mine ? 'Снять бронь' : 'Забронировать'} <span class="reserve-glyph" aria-hidden="true">{wish.mine ? '×' : '→'}</span>
  </button>
{/if}
