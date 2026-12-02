<script lang="ts">
  import type { ModalType, Wish, Wishlist } from '../../shared/types.ts';
  import GiftPhoto from './GiftPhoto.svelte';
  import GiftStatus from './GiftStatus.svelte';
  import WishBar from './WishBar.svelte';
  import WishIcon from './WishIcon.svelte';
  import { brut, giftDate, giftState, type ReservationIssue } from './wish-presentation.ts';

  let { list, wish, onOpen, onOutbound, onFreeWishes, reservationIssue }: {
    list: Wishlist; wish: Wish; onOpen: (type: ModalType, item?: Wish | Wishlist) => void;
    onOutbound: (event: MouseEvent, wish: Wish) => void; onFreeWishes?: () => void; reservationIssue?: ReservationIssue;
  } = $props();
  const state = $derived(giftState(wish, list.editable));
  const date = $derived(wish.date ? giftDate(wish.date) : '');
  const ownerStatus = $derived(state === 'reserved' ? (date ? 'Подарят ' + date + '. ' : '') + 'Кто забронировал — видно в истории.' : '');
</script>

<div class="screen__body">
  <article class="detail">
    <GiftPhoto image={wish.image} {state} hero eager />
    <div class="detail__body stack">
      <GiftStatus {state} date={wish.date} />
      <h1 class="title title--md" tabindex="-1">{wish.title}</h1>
      {#if $brut}
        <dl style="margin:12px 0 0">
          <div class="detail__row"><dt>Цена</dt><dd class="price" style="margin:0">{wish.price || '—'}</dd></div>
          {#if wish.note}<div class="detail__row"><dt>Заметка</dt><dd style="margin:0;max-width:70%">{wish.note}</dd></div>{/if}
          {#if wish.url}<div class="detail__row"><dt>Магазин</dt><dd style="margin:0"><a class="shop-link" href={wish.url} target="_blank" rel="noopener noreferrer" onclick={e => onOutbound(e, wish)}>Открыть ↗</a></dd></div>{/if}
        </dl>
      {:else}
        {#if wish.price}<p class="price" style="margin:0">{wish.price}</p>{/if}
        {#if wish.note}<p class="note">{wish.note}</p>{/if}
        {#if wish.url}<p style="margin:0"><a class="shop-link" href={wish.url} target="_blank" rel="noopener noreferrer" onclick={e => onOutbound(e, wish)}>Открыть в магазине ↗</a></p>{/if}
      {/if}
    </div>
  </article>
  {#if reservationIssue?.wishId === wish.id}<p class="inline-msg" role="status"><WishIcon name="info" size={16} /><span>{reservationIssue.message}</span></p>{/if}
</div>

{#if list.editable}
  <WishBar label="Изменить желание" onClick={() => onOpen('wish', wish)} status={ownerStatus} />
{:else if list.demo}
  <WishBar label="Забронировать" disabled status="Бронь доступна в настоящих списках. Этот — пример." />
{:else if state === 'free'}
  <WishBar label="Забронировать" onClick={() => onOpen('reserve', wish)} status="Другие гости увидят только, что подарок занят." />
{:else if state === 'mine'}
  <WishBar label="Снять бронь" secondary onClick={() => onOpen('reserve', wish)} status={'Подарок за тобой. ' + (date ? 'Дата: ' + date + '.' : 'Дату можно не указывать.')} />
{:else}
  <WishBar label="К свободным подаркам" secondary onClick={onFreeWishes} status="Этот подарок уже выбрал кто-то другой." />
{/if}
