<script lang="ts">
  import './dialog.css';
  import Icon from '../../shared/Icon.svelte';
  import WishPhoto from '../wishlists/WishPhoto.svelte';
  import WishOrder from './WishOrder.svelte';
  import PreviewEditor from './PreviewEditor.svelte';
  import { formatDate } from '../../shared/format.ts';

  import type { EditorForm, ModalType, Wish, Wishlist } from '../../shared/types.ts';

  interface Props {
    dialog: HTMLDialogElement | null;
    modal: ModalType | '';
    editing: Wishlist | Wish | null;
    order: Wish[];
    orderChanged: boolean;
    form: EditorForm;
    formError: string;
    saving: boolean;
    imageBusy: boolean;
    hasNativeBack: boolean;
    shareLink: string;
    listTitle: string;
    notice: string;
    today: string;
    onDismiss: () => void;
    onClose: () => void;
    onSave: (event: SubmitEvent) => void;
    onOpen: (type: ModalType, item?: Wishlist | Wish) => void;
    onCopyLink: (input: HTMLInputElement) => void;
    onSendLink: () => void;
    onOutbound: (event: MouseEvent, wish: Wish) => void;
    editable: boolean;
    demo: boolean;
  }

  let {
    dialog = $bindable(null), modal, editing, order = $bindable(), orderChanged, form = $bindable(), formError, saving,
    imageBusy = $bindable(false), hasNativeBack, shareLink, listTitle, notice, today, onDismiss, onClose, onSave, onOpen, onCopyLink,
    onSendLink, onOutbound, editable, demo,
  }: Props = $props();

  let shareInput = $state<HTMLInputElement | null>(null);
  const isEditor = $derived(modal === 'list' || modal === 'wish');
  $effect(() => {
    const viewport = window.visualViewport;
    const element = dialog;
    if (!modal || !viewport || !element) return;
    // Mobile keyboards can resize or pan only the visual viewport.
    const updateBounds = () => {
      element.style.setProperty('--dialog-height', viewport.height + 'px');
      element.style.setProperty('--dialog-top', viewport.offsetTop + 'px');
    };
    updateBounds();
    viewport.addEventListener('resize', updateBounds);
    viewport.addEventListener('scroll', updateBounds);
    return () => {
      viewport.removeEventListener('resize', updateBounds);
      viewport.removeEventListener('scroll', updateBounds);
    };
  });
  const deleting = $derived(modal === 'deleteList' || modal === 'deleteWish');
  const wish = $derived(editing && 'price' in editing ? editing : null);
  const showReservation = $derived(wish && (demo || !wish.reserved || wish.mine));
  const cancelling = $derived(modal === 'reserve' && Boolean(wish?.mine));
  const title = $derived.by(() => {
    switch (modal) {
      case 'list': return editing ? 'Редактировать список' : 'Новый список';
      case 'wish': return editing ? 'Редактировать желание' : 'Новое желание';
      case 'order': return 'Порядок подарков';
      case 'share': return 'Поделиться списком';
      case 'details': return editing?.title;
      case 'reserve': return cancelling ? 'Снять бронь?' : 'Забронировать подарок';
      case 'deleteList': return 'Удалить список?';
      case 'deleteWish': return 'Удалить желание?';
      default: return '';
    }
  });
</script>

<dialog class="action-dialog" class:editor-screen={isEditor || modal === 'order' || modal === 'details'} bind:this={dialog} aria-labelledby="dialog-title"
  onclose={() => { imageBusy = false; onClose(); }} oncancel={(event) => { if (saving || imageBusy) event.preventDefault(); }}>
  {#if modal !== 'details'}
    <header class="dialog-head">
      <div>
        {#if isEditor || modal === 'order'}
          <p class="dialog-eyebrow">{modal === 'list' && !editing ? 'Мои списки' : listTitle}</p>
        {/if}
        <h2 id="dialog-title">{title}</h2>
      </div>
      <button type="button" class="button outline close-modal" aria-label="Закрыть" onclick={onDismiss} disabled={saving || imageBusy}><Icon name="close" /></button>
    </header>
  {/if}

  {#if modal === 'share'}
    <div class="dialog-body">
      <p class="confirm-copy">По ссылке друзья откроют «{listTitle}» в Telegram{editable ? ' и смогут забронировать подарок' : ''}.</p>
      <label>Ссылка для друзей<input readonly value={shareLink} bind:this={shareInput} /></label>
      <div class="dialog-actions sheet-actions">
        <button class="button primary" onclick={onSendLink}><Icon name="send" size={17} /> В Telegram</button>
        <button class="button outline" onclick={() => { if (shareInput) onCopyLink(shareInput); }}><Icon name="copy" size={17} /> Копировать</button>
      </div>
      {#if notice}<p class="dialog-notice" role="status">{notice}</p>{/if}
    </div>
  {:else if modal === 'details' && wish}
    <div class="dialog-body wish-details" tabindex="-1">
      <article class="details-card">
        <div class="wish-image details-photo" class:empty-photo={!wish.image}>
          <WishPhoto image={wish.image} loading="eager" />
          {#if !wish.image}<span>Нет фото</span>{/if}
        </div>
        <div class="details-copy">
          <p class="booking-state" class:taken={wish.reserved} class:mine={wish.mine}>{wish.mine ? 'Твоя бронь' : wish.reserved ? 'В брони' : 'Свободно'}</p>
          <h2 id="dialog-title">{title}</h2>
          <dl class="details-fields">
            {#if wish.price}<div><dt>Цена</dt><dd class="detail-price">{wish.price}</dd></div>{/if}
            {#if wish.note}<div><dt>Заметка</dt><dd>{wish.note}</dd></div>{/if}
            {#if wish.date}<div><dt>Дата подарка</dt><dd><time datetime={wish.date}>{formatDate(wish.date)}</time></dd></div>{/if}
            {#if wish.url}
              <div><dt>Магазин</dt><dd><a class="shop-link" href={wish.url} target="_blank" rel="noopener noreferrer" onclick={(event) => onOutbound(event, wish)}>Открыть <Icon name="link" size={15} /></a></dd></div>
            {/if}
          </dl>
        </div>
      </article>
    </div>
    {#if !hasNativeBack || editable || showReservation}
      <footer class="form-footer detail-actions">
        {#if editable}
          <button class="button primary" onclick={() => onOpen('wish', wish)}><Icon name="edit" size={17} /> Редактировать</button>
        {:else if showReservation}
          {#if demo}<p class="dialog-notice">Бронь доступна в личных списках.</p>{/if}
          <button class="button" class:primary={!wish.mine} class:outline={wish.mine} disabled={demo} onclick={() => onOpen('reserve', wish)}>{wish.mine ? 'Снять бронь' : 'Забронировать'}</button>
        {/if}
        {#if !hasNativeBack}
          <button type="button" class="button outline" onclick={onDismiss}>Назад к списку</button>
        {/if}
      </footer>
    {/if}
  {:else if modal}
    <form class="action-form" onsubmit={(event) => { if (imageBusy) event.preventDefault(); else onSave(event); }}>
      <fieldset class="dialog-body form-fields" disabled={saving}>
        {#if isEditor}
          {#if modal === 'wish'}
            <PreviewEditor bind:form originalUrl={wish?.url} bind:busy={imageBusy} />
          {/if}
          <label>Название<input required maxlength={modal === 'list' ? 72 : 120} placeholder={modal === 'list' ? 'Например, День рождения' : 'Что хочется'} bind:value={form.title} /></label>
          {#if modal === 'wish'}
            <label><span>Цена <span class="field-option" aria-hidden="true">· необязательно</span></span><input aria-label="Цена" maxlength="48" placeholder="Например, 4 500 ₽" bind:value={form.price} /></label>
          {/if}
          <label><span>Заметка <span class="field-option" aria-hidden="true">· необязательно</span></span><textarea aria-label="Заметка" rows="3" maxlength={modal === 'list' ? 240 : 600} placeholder={modal === 'list' ? 'Подсказка для друзей' : 'Размер, цвет, где купить'} bind:value={form.note}></textarea></label>
          {#if editing}
            <button class="text-button destructive delete-item" type="button" onclick={() => onOpen(modal === 'list' ? 'deleteList' : 'deleteWish', editing)} disabled={saving || imageBusy}>Удалить</button>
          {/if}
        {:else if modal === 'order'}
          <WishOrder bind:wishes={order} />
        {:else if modal === 'reserve' && wish}
          <p class="confirm-copy">{cancelling ? '«' + wish.title + '» снова станет свободным, и его сможет выбрать другой гость.' : '«' + wish.title + '» станет занятым. Другие гости не увидят, кто его выбрал.'}</p>
          {#if !cancelling}
            <label><span>Дата подарка <span class="field-option" aria-hidden="true">· необязательно</span></span><input aria-label="Дата подарка" type="date" min={today} max="9999-12-31" aria-describedby="optional-date" bind:value={form.date} /></label>
            <span id="optional-date" class="field-hint">Сегодня или позже. Дату увидите только ты и владелец списка.</span>
          {/if}
        {:else}
          <p class="confirm-copy">{modal === 'deleteList' ? 'Вместе со списком «' + editing?.title + '» удалятся желания, брони и история.' : '«' + editing?.title + '» исчезнет из списка.'} Вернуть не получится.</p>
        {/if}
      </fieldset>
      <div class="form-footer">
        {#if formError}<p class="form-error" role="alert">{formError}</p>{/if}
        <div class="dialog-actions" class:sheet-actions={!isEditor && modal !== 'order'}>
          {#if deleting || cancelling}
            <button type="submit" class="button danger" disabled={saving}>{cancelling ? 'Снять бронь' : 'Удалить'}</button>
            <button type="button" class="button outline" onclick={onDismiss} disabled={saving}>Отмена</button>
          {:else if modal === 'reserve'}
            <button type="submit" class="button primary" disabled={saving}>{saving ? 'Бронируем…' : 'Забронировать'}</button>
            <button type="button" class="button outline" onclick={onDismiss} disabled={saving}>Отмена</button>
          {:else}
            {#if modal === 'order'}
              <button type="button" class="button outline" onclick={onDismiss} disabled={saving}>Отмена</button>
            {/if}
            <button class="button primary save" type="submit" disabled={saving || imageBusy || modal === 'order' && !orderChanged}>{saving ? 'Сохраняем…' : 'Сохранить'}</button>
          {/if}
        </div>
      </div>
    </form>
  {/if}
</dialog>
