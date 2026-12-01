<script lang="ts">
  import './wish-card.css';
  import { formatDate } from '../../../shared/format.ts';
  import type { Wish } from '../../../shared/types.ts';
  import WishPhoto from '../WishPhoto.svelte';
  import WishActions from './WishActions.svelte';
  import type { WishlistViewProps } from './types.ts';

  let { list, wish, position, eager, action, onOpen, onOutbound }: Pick<WishlistViewProps, 'list' | 'action' | 'onOpen' | 'onOutbound'> & {
    wish: Wish; position: number; eager: boolean;
  } = $props();
</script>

<article class="wish-card" class:editable={list.editable} class:taken={!list.editable && wish.reserved && !wish.mine}>
  <div class="wish-summary">
    <div class="wish-image">
      <WishPhoto image={wish.image} loading={eager ? 'eager' : 'lazy'} priority={eager ? 'high' : 'auto'} sizes="(max-width: 650px) 46vw, 210px" />
    </div>
    <div class="wish-caption">
      <span class="wish-index" aria-hidden="true">{String(position).padStart(2, '0')}</span>
      <h2><button class="wish-title-button" onclick={() => onOpen('details', wish)}>{wish.title}</button></h2>
      <div class="wish-meta">
        {#if wish.price}<p class="wish-price">{wish.price}</p>{/if}
        <p class="wish-status" class:booked={wish.reserved} class:mine={wish.mine}>
          {wish.reserved ? (wish.mine ? 'Твоя бронь' : 'В брони') : 'Свободно'}{#if wish.date} · <time datetime={wish.date}>{formatDate(wish.date)}</time>{/if}
        </p>
      </div>
    </div>
  </div>
  <WishActions {list} {wish} {action} {onOpen} {onOutbound} />
</article>
