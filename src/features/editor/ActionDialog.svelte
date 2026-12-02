<script lang="ts">
  import { onMount } from 'svelte';
  import { haptic, inTelegram, telegram } from '../../platform/telegram.ts';
  import { countLabel, localDate } from '../../shared/format.ts';
  import type { Wishlist, Wish } from '../../shared/types.ts';
  import EditorNotice from './EditorNotice.svelte';

  interface Props {
    type: 'share' | 'reserve' | 'deleteWish' | 'deleteList';
    list: Wishlist;
    wish: Wish | null;
    date?: string;
    shareLink: string;
    error: string;
    saving: boolean;
    onDismiss: () => void;
    onSave: (event: SubmitEvent) => void;
    notify: (message: string) => void;
  }

  let { type, list, wish, date = $bindable(), shareLink, error, saving, onDismiss, onSave, notify }: Props = $props();
  let dialog: HTMLDialogElement;
  let urlInput = $state<HTMLInputElement>();
  let dateInput = $state<HTMLInputElement>();
  let today = $state(localDate());
  let dateError = $state('');
  let copyState = $state<'idle' | 'copied' | 'manual'>('idle');
  let copyTimer: ReturnType<typeof setTimeout>;
  const cancelBooking = $derived(type === 'reserve' && wish?.mine);
  const book = $derived(type === 'reserve' && !cancelBooking);
  const title = $derived.by(() => {
    if (type === 'share') return list.editable ? 'Поделиться списком' : 'Переслать список';
    if (type === 'deleteList') return 'Удалить «' + list.title + '»?';
    if (type === 'deleteWish') return 'Удалить желание?';
    return cancelBooking ? 'Снять бронь?' : 'Забронировать подарок?';
  });
  const description = $derived.by(() => {
    if (type === 'share') return list.editable ? 'По ссылке друзья откроют список в Telegram и смогут забронировать подарок.' : 'Ссылка откроет этот вишлист в Telegram.';
    if (type === 'deleteList') return list.wishes.length
      ? 'Вместе со списком удалятся ' + countLabel(list.wishes.length) + ', брони гостей и история. Вернуть не получится.'
      : 'Список пустой, удалится только он.';
    const name = '«' + wish?.title + '»';
    if (type === 'deleteWish') return name + ' исчезнет из списка' + (wish?.reserved ? ', а бронь гостя снимется' : '') + '. Вернуть не получится.';
    return cancelBooking
      ? name + ' снова станет свободным, и его сможет выбрать кто-то другой.'
      : name + ' станет занятым. Другие гости не увидят, кто его выбрал.';
  });
  const submitLabel = $derived.by(() => {
    if (book) return saving ? 'Бронируем…' : 'Забронировать';
    if (cancelBooking) return saving ? 'Снимаем…' : 'Снять бронь';
    if (saving) return 'Удаляем…';
    if (type === 'deleteList') return list.wishes.length ? 'Удалить список и желания' : 'Удалить список';
    return 'Удалить';
  });

  onMount(() => {
    dialog.showModal();
    const viewport = window.visualViewport;
    const updateViewport = () => {
      if (!viewport) return;
      dialog.style.setProperty('--sheet-height', viewport.height + 'px');
      dialog.style.setProperty('--sheet-top', viewport.offsetTop + 'px');
    };
    updateViewport();
    viewport?.addEventListener('resize', updateViewport);
    viewport?.addEventListener('scroll', updateViewport);
    return () => {
      clearTimeout(copyTimer);
      viewport?.removeEventListener('resize', updateViewport);
      viewport?.removeEventListener('scroll', updateViewport);
      dialog?.close();
    };
  });

  $effect(() => {
    if (!book) return;
    let timer: ReturnType<typeof setTimeout>;
    const updateToday = () => {
      clearTimeout(timer);
      const now = new Date();
      today = localDate(now);
      const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      timer = setTimeout(updateToday, midnight.getTime() - now.getTime());
    };
    updateToday();
    document.addEventListener('visibilitychange', updateToday);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', updateToday);
    };
  });

  function submit(event: SubmitEvent) {
    event.preventDefault();
    if (type === 'share') return;
    if (book && (dateInput?.validity.badInput || date && (date < localDate() || date > '9999-12-31'))) {
      dateError = 'Выбери сегодняшнюю или будущую дату';
      dateInput?.focus();
      return;
    }
    onSave(event);
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(shareLink);
    } catch {
      if (!dialog?.open || !urlInput) return;
      urlInput.focus();
      urlInput.select();
      try {
        if (!document.execCommand('copy')) { copyState = 'manual'; return; }
      } catch {
        copyState = 'manual';
        return;
      }
    }
    if (!dialog?.open) return;
    copyState = 'copied';
    notify('Ссылка скопирована');
    haptic();
    clearTimeout(copyTimer);
    copyTimer = setTimeout(() => copyState = 'idle', 2200);
  }

  function sendLink() {
    const url = `https://t.me/share/url?url=${encodeURIComponent(shareLink)}&text=${encodeURIComponent(list.title)}`;
    if (inTelegram && telegram?.openTelegramLink) telegram.openTelegramLink(url);
    else window.open(url, '_blank', 'noopener,noreferrer');
  }
</script>

<dialog bind:this={dialog} class="scrim dialog-scrim" aria-labelledby="sheet-title" aria-describedby="sheet-description"
  oncancel={(event) => { event.preventDefault(); onDismiss(); }}
  onclick={(event) => { if (event.currentTarget === event.target) onDismiss(); }}>
  <form class="sheet" novalidate onsubmit={submit}>
    <h2 id="sheet-title" tabindex="-1">{title}</h2>
    <p id="sheet-description">{description}</p>
    {#if book}
      <div class="field">
        <label for="b-date">Когда подаришь <span class="opt">· необязательно</span></label>
        <input class="input" type="date" id="b-date" min={today} max="9999-12-31" bind:this={dateInput} bind:value={date}
          disabled={saving} aria-invalid={!!dateError} aria-describedby="date-help" oninput={() => dateError = ''} />
        {#if dateError}<span class="err" id="date-help" role="alert">{dateError}</span>
        {:else}<span class="hint" id="date-help">Сегодня или позже. Дату увидите только ты и владелец списка.</span>{/if}
      </div>
    {:else if type === 'share'}
      <div class="field">
        <label for="s-url">Ссылка на список</label>
        <input class="input" id="s-url" readonly value={shareLink} bind:this={urlInput} onfocus={(event) => event.currentTarget.select()} />
        {#if copyState === 'manual'}<span class="hint" role="status">Скопировать не вышло. Ссылка выделена — скопируй её вручную.</span>{/if}
      </div>
    {/if}
    {#if error}<EditorNotice message={error} alert />{/if}
    <div class="sheet__actions">
      {#if type === 'share'}
        <button type="button" class="btn btn--block btn--primary btn--lg" onclick={sendLink}>Отправить в чат</button>
        <button type="button" class="btn btn--block btn--secondary" onclick={copyLink}>{copyState === 'copied' ? 'Скопировано ✓' : 'Скопировать ссылку'}</button>
        <button type="button" class="btn btn--block btn--text" onclick={onDismiss}>Готово</button>
      {:else}
        <button type="submit" class="btn btn--block btn--lg" class:btn--primary={book} class:btn--danger={!book} disabled={saving} aria-busy={saving}>{submitLabel}</button>
        <button type="button" class="btn btn--block btn--secondary" onclick={onDismiss} disabled={saving}>{book ? 'Отмена' : cancelBooking ? 'Оставить за мной' : 'Оставить'}</button>
      {/if}
    </div>
  </form>
</dialog>

<style>
  .dialog-scrim {
    top: var(--sheet-top, 0px);
    bottom: auto;
    width: 100%;
    max-width: none;
    height: var(--sheet-height, 100dvh);
    max-height: 100dvh;
    margin: 0;
    padding-inline: 0;
    padding-bottom: 0;
    border: 0;
    color: inherit;
  }
  .dialog-scrim::backdrop { background: transparent; }
  .dialog-scrim:not([open]) { display: none; }
</style>
