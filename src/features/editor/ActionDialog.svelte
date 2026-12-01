<script lang="ts">
  import './dialog.css';
  import Icon from '../../shared/Icon.svelte';
  import WishPhoto from '../wishlists/WishPhoto.svelte';
  import PreviewEditor from './PreviewEditor.svelte';
  import { formatDate } from '../../shared/format.ts';

  import type { EditorForm, ModalType, Wish, Wishlist } from '../../shared/types.ts';

  interface Props {
    dialog: HTMLDialogElement | null;
    modal: ModalType | '';
    editing: Wishlist | Wish | null;
    form: EditorForm;
    formError: string;
    saving: boolean;
    imageBusy: boolean;
    shareLink: string;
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
    dialog = $bindable(null), modal, editing, form = $bindable(), formError, saving,
    imageBusy = $bindable(false), shareLink, notice, today, onDismiss, onClose, onSave, onOpen, onCopyLink,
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
  const cancelling = $derived(modal === 'reserve' && Boolean(wish?.mine));
  const title = $derived.by(() => {
    switch (modal) {
      case 'list': return editing ? 'Редактировать список' : 'Новый список';
      case 'wish': return editing ? 'Редактировать желание' : 'Новое желание';
      case 'share': return 'Поделиться списком';
      case 'details': return editing?.title;
      case 'reserve': return cancelling ? 'Снять бронь?' : 'Забронировать подарок';
      case 'deleteList': return 'Удалить список?';
      case 'deleteWish': return 'Удалить желание?';
      default: return '';
    }
  });
</script>

<dialog class="action-dialog" class:editor-screen={isEditor} bind:this={dialog} aria-labelledby="dialog-title" onclose={() => { imageBusy = false; onClose(); }} oncancel={(event) => { if (saving || imageBusy) event.preventDefault(); }}>
  <div class="dialog-head">
    <h2 id="dialog-title">{title}</h2>
    <button class="button outline close-modal" aria-label="Закрыть" onclick={onDismiss} disabled={saving || imageBusy}><Icon name="close" /></button>
  </div>

  {#if modal === 'share'}
    <div class="dialog-body">
      <label>Ссылка для друзей<input readonly value={shareLink} bind:this={shareInput} /></label>
      <div class="dialog-actions share-actions">
        <button class="button outline" onclick={() => { if (shareInput) onCopyLink(shareInput); }}><Icon name="copy" size={17} /> Копировать</button>
        <button class="button primary" onclick={onSendLink}><Icon name="send" size={17} /> В Telegram</button>
      </div>
    </div>
    {#if notice}<p class="dialog-notice" role="status">{notice}</p>{/if}
  {:else if modal === 'details' && wish}
    <div class="dialog-body wish-details">
      {#if wish.image}
        <div class="wish-image details-photo"><WishPhoto image={wish.image} loading="eager" /></div>
      {/if}
      {#if wish.note}<p class="details-note">{wish.note}</p>{/if}
      {#if wish.price}<p class="price">{wish.price}</p>{/if}
      {#if wish.date}<p class="booking-date">Дата подарка · <time datetime={wish.date}>{formatDate(wish.date)}</time></p>{/if}
      {#if wish.reserved}<p class="booking-state"><Icon name="check" size={17} /> {wish.mine ? 'Твоя бронь' : 'В брони'}</p>{/if}
      {#if wish.url || editable || (!demo && (!wish.reserved || wish.mine))}
        <div class="dialog-actions detail-actions">
          {#if wish.url}
            <a class="button outline" href={wish.url} target="_blank" rel="noopener noreferrer" onclick={(event) => onOutbound(event, wish)}><Icon name="link" size={16} /> Открыть</a>
          {/if}
          {#if editable}
            <button class="button outline" onclick={() => onOpen('wish', wish)}><Icon name="edit" size={17} /> Редактировать</button>
          {:else if !demo && (!wish.reserved || wish.mine)}
            <button class="button primary" onclick={() => onOpen('reserve', wish)}>{wish.mine ? 'Снять бронь' : 'Забронировать'}</button>
          {/if}
        </div>
      {/if}
    </div>
  {:else if modal}
    <form class="action-form" onsubmit={(event) => { if (imageBusy) event.preventDefault(); else onSave(event); }}>
      <div class="dialog-body form-fields">
        {#if isEditor}
          {#if modal === 'wish'}
            <PreviewEditor bind:form originalUrl={wish?.url} bind:busy={imageBusy} />
          {/if}
          <label>Название<input required maxlength={modal === 'list' ? 72 : 120} placeholder={modal === 'list' ? 'Например, на день рождения' : 'Например, серебряное кольцо'} bind:value={form.title} /></label>
          {#if modal === 'wish'}
            <label>Цена<input maxlength="48" placeholder="Например, 2 500 ₽" bind:value={form.price} /></label>
          {/if}
          <label>Заметка<textarea rows="2" maxlength={modal === 'list' ? 240 : 600} placeholder="По желанию" bind:value={form.note}></textarea></label>
        {:else if modal === 'reserve' && wish}
          <div class="booking-gift">
            <div class="wish-image booking-photo"><WishPhoto image={wish.image} loading="eager" sizes="60px" /></div>
            <div><strong>{wish.title}</strong>{#if wish.price}<p>{wish.price}</p>{/if}</div>
          </div>
          {#if !cancelling}
            <label>Дата подарка<input type="date" min={today} max="9999-12-31" aria-describedby="optional-date" bind:value={form.date} /></label>
            <span id="optional-date" class="optional-field">Необязательно</span>
          {/if}
        {:else}
          <p class="confirm-copy">{modal === 'deleteList' ? 'Все желания из этого списка тоже удалятся.' : editing?.title}</p>
        {/if}
      </div>
      <div class="form-footer">
        {#if formError}<p class="form-error" role="alert">{formError}</p>{/if}
        <div class="dialog-actions">
          {#if deleting || cancelling}
            <button type="button" class="button outline" onclick={onDismiss} disabled={saving}>Отмена</button>
            <button type="submit" class="button danger" disabled={saving}>{cancelling ? 'Снять бронь' : 'Удалить'}</button>
          {:else if modal === 'reserve'}
            <button type="button" class="button outline" onclick={onDismiss} disabled={saving}>Отмена</button>
            <button type="submit" class="button primary" disabled={saving}>{saving ? 'Бронируем…' : 'Забронировать'}</button>
          {:else}
            {#if editing}
              <button class="text-button destructive" type="button" onclick={() => onOpen(modal === 'list' ? 'deleteList' : 'deleteWish', editing)} disabled={saving || imageBusy}>Удалить</button>
            {/if}
            <button class="button primary save" type="submit" disabled={saving || imageBusy}>{saving ? 'Сохраняем…' : 'Сохранить'}</button>
          {/if}
        </div>
      </div>
    </form>
  {/if}
</dialog>
