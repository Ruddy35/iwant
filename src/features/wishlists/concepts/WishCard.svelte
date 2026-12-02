<script lang="ts">
  import type { Wish } from '../../../shared/types.ts';
  import GiftPhoto from '../GiftPhoto.svelte';
  import GiftStatus from '../GiftStatus.svelte';
  import WishIcon from '../WishIcon.svelte';
  import { giftState, brut } from '../wish-presentation.ts';
  import type { createGiftDrag } from '../gift-drag.svelte.ts';
  import type { WishlistViewProps } from './types.ts';

  let { list, wish, position, count, eager, action, onOpen, onMore, reordering, saving, onMove, drag, reservationIssue }:
    Pick<WishlistViewProps, 'list' | 'action' | 'onOpen' | 'reservationIssue'> & {
      wish: Wish; position: number; count: number; eager: boolean; onMore: (wish: Wish) => void;
      reordering: boolean; saving: boolean; onMove: (id: string, to: number) => void; drag: ReturnType<typeof createGiftDrag>;
    } = $props();
  const state = $derived(giftState(wish, list.editable));
  const movement = $derived(drag.current);
  const dragging = $derived(movement?.id === wish.id);
  function open(event: MouseEvent) {
    if (!reordering && (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)) return;
    event.preventDefault();
    if (!reordering) onOpen('details', wish);
  }
  function onKey(event: KeyboardEvent) {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    event.preventDefault();
    onMove(wish.id, position + (event.key === 'ArrowUp' ? -1 : 1));
  }
</script>

<li class={'gift gift--' + state} class:is-reorder={reordering} class:is-dragging={dragging} class:is-over={!dragging && movement?.over === wish.id}
  data-gid={wish.id} style:transform={dragging && movement ? 'translate(' + movement.dx + 'px,' + movement.dy + 'px)' : 'none'}>
  <a class="gift-link" href={'?list=' + list.id + '&wish=' + wish.id} onclick={open}
    aria-disabled={reordering || undefined} tabindex={reordering ? -1 : undefined} draggable="false">
    <GiftPhoto image={wish.image} {eager} {state} sizes="(max-width: 650px) 46vw, 220px" />
    <span class="gift-body"><span class="gift-idx">{String(position + 1).padStart(2, '0')}</span><span class="gift-title">{wish.title}</span>
      <span class="gift-meta"><span class="price">{wish.price || ($brut ? '—' : '')}</span><GiftStatus {state} date={wish.date} /></span></span>
  </a>
  {#if reordering}
    <div class="reorder" role="group" aria-label={'Позиция ' + (position + 1) + ' из ' + count}>
      <button type="button" class="drag-handle" aria-label={'Перетащить «' + wish.title + '». Стрелки вверх и вниз тоже двигают'}
        onpointerdown={event => drag.start(wish.id, event)} onpointermove={drag.track} onpointerup={drag.end}
        onpointercancel={drag.cancel} onlostpointercapture={drag.cancel} onkeydown={onKey} disabled={saving}><WishIcon name="drag" size={20} /></button>
      <button type="button" class="icon-btn" onclick={() => onMove(wish.id, position - 1)} disabled={saving || !position}
        aria-label={'Выше: ' + wish.title}><WishIcon name="up" /></button>
      <button type="button" class="icon-btn" onclick={() => onMove(wish.id, position + 1)} disabled={saving || position === count - 1}
        aria-label={'Ниже: ' + wish.title}><WishIcon name="down" /></button>
    </div>
  {:else if list.editable}
    <button type="button" class="icon-btn gift-more" onclick={() => onMore(wish)} aria-label={'Действия: ' + wish.title}><WishIcon name="more" size={20} /></button>
  {:else if !list.demo}
    <div class="gift-action">
      {#if state === 'free' || state === 'mine'}
        <button type="button" class="btn btn--sm btn--arrow" class:btn--primary={state === 'free'} class:btn--secondary={state === 'mine'}
          disabled={Boolean(action)} onclick={() => onOpen('reserve', wish)}>
          {state === 'free' ? 'Забронировать' : 'Снять бронь'}{#if $brut}<span aria-hidden="true">{state === 'free' ? '→' : '×'}</span>{/if}
        </button>
      {/if}
    </div>
    {#if reservationIssue?.wishId === wish.id}<p class="inline-msg" role="status"><WishIcon name="info" size={16} /><span>{reservationIssue.message}</span></p>{/if}
  {/if}
</li>
