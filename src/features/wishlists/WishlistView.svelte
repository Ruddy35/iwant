<script lang="ts">
  import { onDestroy } from 'svelte';
  import { ApiError } from '../../platform/api-error.ts';
  import { api } from '../../platform/api.ts';
  import { countLabel } from '../../shared/format.ts';
  import type { Wish, Wishlist } from '../../shared/types.ts';
  import FilterBar from './concepts/FilterBar.svelte';
  import ListActions from './concepts/ListActions.svelte';
  import WishCard from './concepts/WishCard.svelte';
  import WishlistEmpty from './concepts/WishlistEmpty.svelte';
  import type { WishlistViewProps } from './concepts/types.ts';
  import { createGiftDrag } from './gift-drag.svelte.ts';
  import { brut } from './wish-presentation.ts';
  import WishBar from './WishBar.svelte';
  import WishIcon from './WishIcon.svelte';
  import WishMenu from './WishMenu.svelte';

  let { list, filter, action, onOpen, onCopyDemo, onHistory, onFilter, onOrderSaved, onOrderModeChange, onMenuChange, notify, reservationIssue }: WishlistViewProps = $props();

  let menu = $state.raw<Wish | null>(null);
  let draft = $state.raw<Wish[] | null>(null);
  let originalIds: string[] = [];
  let saving = $state(false);
  let failure = $state('');
  const controller = new AbortController();
  const reserved = $derived(list.wishes.filter(wish => wish.reserved).length);
  const items = $derived(draft ?? list.wishes);
  const visible = $derived(items.map((wish, position) => ({ wish, position })).filter(({ wish }) =>
    draft || filter === 'all' || (filter === 'reserved' ? wish.reserved : !wish.reserved)));
  const firstPhoto = $derived(visible.find(({ wish }) => wish.image)?.wish.id);

  const drag = createGiftDrag((id, target) => move(id, draft?.findIndex(wish => wish.id === target) ?? -1));
  onDestroy(() => {
    controller.abort();
    if (draft) onOrderModeChange?.(false);
    if (menu) onMenuChange?.(false);
  });

  function openMenu(wish: Wish) {
    menu = wish;
    onMenuChange?.(true);
  }

  export function dismissMenu() {
    menu = null;
    onMenuChange?.(false);
  }

  function resetOrder(source: Wishlist) {
    originalIds = source.wishes.map(wish => wish.id);
    draft = source.wishes;
  }

  function beginOrder() {
    resetOrder(list);
    onOrderModeChange?.(true);
  }

  function move(id: string, to: number) {
    if (!draft || saving || to < 0 || to >= draft.length) return;
    const from = draft.findIndex(wish => wish.id === id);
    if (from < 0 || from === to) return;
    const next = [...draft];
    const [wish] = next.splice(from, 1);
    next.splice(to, 0, wish);
    draft = next;
    failure = '';
  }

  function finishOrder() {
    drag.cancel();
    draft = null;
    failure = '';
    onOrderModeChange?.(false);
  }

  export function cancelOrder() {
    if (!saving) finishOrder();
  }

  function publish(fresh: Wishlist) {
    list = fresh;
    onOrderSaved?.(fresh);
  }

  async function saveOrder() {
    if (!draft || saving) return;
    const wishIds = draft.map(wish => wish.id);
    if (wishIds.every((id, position) => id === originalIds[position])) {
      finishOrder();
      return;
    }
    const path = '/lists/' + list.id;
    const { signal } = controller;
    saving = true;
    failure = '';
    try {
      const fresh = await api<Wishlist>(path + '/order', 'PUT', { ifMatch: originalIds, wishIds }, signal);
      if (signal.aborted) return;
      publish(fresh);
      finishOrder();
      notify?.('Порядок сохранён — гости видят его так же');
    } catch (error) {
      if (signal.aborted) return;
      if (error instanceof ApiError && error.status === 409) {
        const fresh = await api<Wishlist>(path + '?record=0', 'GET', undefined, signal).catch(() => null);
        if (signal.aborted) return;
        if (fresh) {
          resetOrder(fresh);
          publish(fresh);
          failure = 'Список изменился. Проверь новый порядок и повтори перестановку.';
        } else failure = 'Список изменился. Проверь соединение и попробуй сохранить ещё раз.';
      } else failure = error instanceof Error ? error.message : 'Не удалось сохранить изменения.';
    } finally {
      saving = false;
    }
  }
</script>

<div class="screen__body">
  <header class="head">
    <p class="eyebrow">{list.demo ? 'Пример вишлиста' : list.editable ? 'Мой вишлист' : (list.author ? 'Автор: ' + list.author : 'Вишлист по ссылке')}</p>
    <h1 class="title" tabindex="-1">{list.title}</h1>
    {#if list.note}<p class="note">{list.note}</p>{/if}
    {#if list.editable}
      <p class="meta" style="margin:0">{countLabel(list.wishes.length)} · {reserved} в брони</p>
      <ListActions {list} {onOpen} {onHistory} disabled={saving} />
    {:else if !list.demo}
      <div class="row row--between"><span class="meta">{countLabel(list.wishes.length)} · {list.wishes.length - reserved} свободно</span>
        <button type="button" class="btn btn--secondary btn--sm" onclick={() => onOpen('share')}><WishIcon name="forward" size={17} />Переслать</button></div>
    {/if}
  </header>
  {#if list.demo}
    <div class="notice"><WishIcon name="eye" /><div class="notice__body">Здесь можно смотреть подарки и переходить в магазины. Бронировать можно в настоящих списках.</div></div>
  {/if}
  {#if list.wishes.length && !draft}<FilterBar {list} {reserved} {filter} {onFilter} />{/if}
  {#if list.editable && (draft || (list.wishes.length > 1 && filter === 'all'))}
    <div class="list-tools" class:is-on={draft}>
      <span class="list-tools__hint" role="status">{draft ? 'Тяни за ⠿ или жми стрелки' : 'Гости видят желания в этом порядке'}</span>
      {#if !draft}<button type="button" class={'btn btn--sm ' + ($brut ? 'btn--secondary' : 'btn--text')} onclick={beginOrder} aria-pressed="false"><WishIcon name="order" size={17} />Порядок</button>{/if}
    </div>
  {/if}
  {#if !visible.length}<WishlistEmpty {list} {filter} {onFilter} />{/if}
  {#if visible.length}
    <ul class="gifts" aria-label="Желания">
      {#each visible as { wish, position } (wish.id)}
        <WishCard {list} {wish} {position} count={items.length} {action} {onOpen} eager={wish.id === firstPhoto}
          onMore={openMenu} reordering={Boolean(draft)} {saving} onMove={move} {drag} {reservationIssue} />
      {/each}
    </ul>
  {/if}
</div>

{#if draft}
  <WishBar error={failure} label={saving ? 'Сохраняем…' : 'Готово'} onClick={saveOrder} busy={saving} />
{:else if list.editable}
  <WishBar label="Добавить желание" plus onClick={() => onOpen('wish')} />
{:else if list.demo}
  <WishBar label="Скопировать в мои списки" onClick={onCopyDemo} busy={Boolean(action)} />
{/if}

{#if menu}<WishMenu wish={menu} onClose={dismissMenu} {onOpen} />{/if}
