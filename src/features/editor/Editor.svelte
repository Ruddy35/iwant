<script lang="ts">
  import { ApiError } from '../../platform/api-error.ts';
  import { localDate } from '../../shared/format.ts';
  import { tick } from 'svelte';
  import { api } from '../../platform/api.ts';
  import { haptic, inTelegram, telegram } from '../../platform/telegram.ts';
  import type { EditorForm, ModalType, Wish, Wishlist } from '../../shared/types.ts';
  import ActionDialog from './ActionDialog.svelte';

  type ModalItem = Wishlist | Wish;

  interface Props {
    list: Wishlist | null;
    modal: ModalType | '';
    hasNativeBack: boolean;
    shareLink: string;
    notice: string;
    notify: (message: string) => void;
    onShowList: (list: Wishlist, resetFilter?: boolean) => void;
    onDeleteList: (id: string) => void;
    onViewWish: (wish: Wish) => void;
    onOutbound: (event: MouseEvent, wish: Wish) => void;
  }

  let { list = $bindable(), modal = $bindable(), hasNativeBack, shareLink, notice, notify,
    onShowList, onDeleteList, onViewWish, onOutbound }: Props = $props();
  let dialog = $state<HTMLDialogElement | null>(null);
  let editing = $state<ModalItem | null>(null);
  let form = $state<EditorForm>({});
  let order = $state.raw<Wish[]>([]);
  let originalIds = $state.raw<string[]>([]);
  const orderChanged = $derived(order.some((wish, index) => wish.id !== originalIds[index]));
  let formError = $state('');
  let saving = $state(false);
  let imageBusy = $state(false);

  let today = $state(localDate());

  $effect(() => {
    if (modal !== 'reserve') return;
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

  function resetOrder(source: Wishlist) {
    order = source.wishes;
    originalIds = source.wishes.map(wish => wish.id);
  }

  export async function open(type: ModalType, item: ModalItem | null = null) {
    if (saving || imageBusy) return;
    if (type === 'order') {
      if (!item || !('wishes' in item) || !item.editable) return;
      resetOrder(item);
    }
    editing = item;
    form = item ? { title: item.title, note: item.note } : {};
    if (item && 'price' in item) {
      const { price, url, image, date } = item;
      Object.assign(form, { price, url, image, date });
    }
    formError = '';
    modal = type;
    await tick();
    if (dialog && !dialog.open) dialog.showModal();
    if (type === 'details' && item && 'price' in item) onViewWish(item);
  }

  export function dismiss() {
    if (!saving && !imageBusy) dialog?.close();
  }

  async function save(event: SubmitEvent) {
    event.preventDefault();
    if (saving || imageBusy) return;
    const active = list;
    const type = modal;
    const item = editing;
    const wish = item && 'price' in item ? item : null;
    if (type === 'order' && (!active?.editable || active.id !== item?.id || !orderChanged)) return;
    saving = true;
    formError = '';
    try {
      if (type === 'list') {
        const path = item ? `/lists/${item.id}` : '/lists';
        onShowList(await api<Wishlist>(path, item ? 'PATCH' : 'POST', form));
        notify(item ? 'Список обновлён' : 'Список создан');
      } else if (type === 'order' && active) {
        const body = { wishIds: order.map(wish => wish.id), ifMatch: originalIds };
        onShowList(await api<Wishlist>(`/lists/${active.id}/order`, 'PUT', body));
        notify('Порядок подарков сохранён');
      } else if (type === 'wish' && active) {
        const path = `/lists/${active.id}/wishes${wish ? `/${wish.id}` : ''}`;
        const body = wish ? { ...form, ifMatch: wish } : form;
        onShowList(await api<Wishlist>(path, wish ? 'PATCH' : 'POST', body), true);
        notify(wish ? 'Желание обновлено' : 'Желание добавлено');
      } else if (type === 'deleteList' && active) {
        await api(`/lists/${active.id}`, 'DELETE');
        onDeleteList(active.id);
        notify('Список удалён');
      } else if (type === 'deleteWish' && active && wish) {
        onShowList(await api<Wishlist>(`/lists/${active.id}/wishes/${wish.id}`, 'DELETE'));
        notify('Желание удалено');
      } else if (type === 'reserve' && active && wish) {
        const path = `/lists/${active.id}/wishes/${wish.id}/reserve`;
        list = await api<Wishlist>(path, wish.mine ? 'DELETE' : 'PUT', wish.mine ? undefined : { date: form.date || '', utcOffsetMinutes: -new Date().getTimezoneOffset() });
        notify(wish.mine ? 'Бронь снята' : 'Подарок забронирован');
      }
      dialog?.close();
      haptic();
    } catch (error) {
      formError = error instanceof Error ? error.message : 'Не удалось сохранить изменения.';
      const conflict = error instanceof ApiError && error.status === 409;
      if (active && (type === 'reserve' || (type === 'wish' || type === 'order') && conflict)) {
        const fresh = await api<Wishlist>(`/lists/${active.id}?record=0`).catch(() => null);
        if (fresh) list = fresh;
        if (type === 'order') {
          if (fresh) resetOrder(fresh);
          formError = fresh
            ? 'Список изменился. Проверь новый порядок и повтори перестановку.'
            : 'Список изменился. Проверь соединение и попробуй сохранить ещё раз.';
        }
      }
    } finally {
      saving = false;
    }
  }

  async function copyLink(input: HTMLInputElement) {
    try {
      await navigator.clipboard.writeText(shareLink);
      notify('Ссылка скопирована');
    } catch {
      input.focus();
      input.select();
      try {
        if (document.execCommand('copy')) { notify('Ссылка скопирована'); return; }
      } catch { /* The link stays selected for manual copying. */ }
      notify('Скопируй выделенную ссылку');
    }
  }

  function sendLink() {
    if (!list) return;
    const url = `https://t.me/share/url?url=${encodeURIComponent(shareLink)}&text=${encodeURIComponent(list.title)}`;
    if (inTelegram && telegram?.openTelegramLink) telegram.openTelegramLink(url);
    else window.open(url, '_blank', 'noopener,noreferrer');
  }
</script>

<ActionDialog bind:dialog bind:order {orderChanged} bind:form bind:imageBusy {modal} {editing} {formError} {saving} {hasNativeBack} {shareLink} {notice}
  listTitle={list?.title || ''} {today} onDismiss={dismiss} onClose={() => modal = ''} onSave={save} onOpen={open}
  onCopyLink={copyLink} onSendLink={sendLink} {onOutbound}
  editable={Boolean(list?.editable)} demo={Boolean(list?.demo)} />
