<script lang="ts">
  import { tick } from 'svelte';
  import { api } from '../../platform/api.ts';
  import { ApiError } from '../../platform/api-error.ts';
  import { haptic } from '../../platform/telegram.ts';
  import { formatDate } from '../../shared/format.ts';
  import type { EditorForm, ModalType, Wish, Wishlist } from '../../shared/types.ts';
  import ActionDialog from './ActionDialog.svelte';
  import EditorNotice from './EditorNotice.svelte';
  import PreviewEditor from './PreviewEditor.svelte';

  type ModalItem = Wishlist | Wish;
  type Sheet = 'reserve' | 'share' | 'deleteWish' | 'deleteList';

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
    onReservationConflict?: (wishId: string, message: string) => void;
  }

  let { list = $bindable(), modal = $bindable(), shareLink, notify, onShowList, onDeleteList,
    onViewWish, onReservationConflict }: Props = $props();
  let editing = $state.raw<ModalItem | null>(null);
  let form = $state<EditorForm>({});
  let confirmation = $state<'deleteWish' | 'deleteList' | ''>('');
  const isEditor = $derived(modal === 'list' || modal === 'wish');
  const wish = $derived(editing && 'price' in editing ? editing : null);
  const sheet: Sheet | '' = $derived(confirmation || (modal === 'share' || modal === 'reserve' || modal === 'deleteWish' || modal === 'deleteList' ? modal : ''));
  const title = $derived(modal === 'list' ? editing ? 'Изменить список' : 'Новый список' : editing ? 'Изменить желание' : 'Новое желание');
  let formError = $state('');
  let sheetError = $state('');
  let titleError = $state('');
  let saving = $state(false);
  let imageBusy = $state(false);
  let heading = $state<HTMLHeadingElement>();
  let titleInput = $state<HTMLInputElement>();
  let preview = $state<ReturnType<typeof PreviewEditor>>();
  let previewTitle = $state('');
  let errorPanel = $state<HTMLDivElement>();

  export async function open(type: ModalType, item: ModalItem | null = null) {
    if (saving || imageBusy) return;
    if (type === 'details') {
      if (item && 'price' in item) onViewWish(item);
      return;
    }
    if (type === 'order') return;
    if (type === 'reserve' && (!item || !('price' in item) || list?.demo || (item.reserved && !item.mine))) return;
    editing = item;
    form = item ? { title: item.title, note: item.note } : {};
    if (item && 'price' in item) Object.assign(form, { price: item.price, url: item.url, image: item.image });
    formError = sheetError = titleError = previewTitle = '';
    confirmation = '';
    modal = type;
    if (type === 'list' || type === 'wish') {
      await tick();
      heading?.focus({ preventScroll: true });
      heading?.closest('.viewport')?.scrollTo(0, 0);
    }
  }

  export function dismiss() {
    if (saving || imageBusy) return;
    if (confirmation) {
      confirmation = '';
      sheetError = '';
    } else {
      modal = '';
    }
  }

  async function refreshAfterConflict(active: Wishlist, previous: Wish, type: ModalType) {
    const fresh = await api<Wishlist>(`/lists/${active.id}?record=0`).catch(() => null);
    if (!fresh) return;
    list = fresh;
    const current = fresh.wishes.find(item => item.id === previous.id);
    if (type === 'reserve' && (!current || !!current.mine !== !!previous.mine || current.reserved && !current.mine)) {
      const message = current?.reserved && !current.mine
        ? 'Пока ты выбирал, этот подарок забронировал другой гость. Посмотри свободные.'
        : 'Бронь уже изменилась. Список обновлён.';
      modal = '';
      if (onReservationConflict && current) onReservationConflict(previous.id, message);
      else notify(message);
    } else if (type === 'wish' && current) {
      // Keep the user's edits and pick up remotely changed fields they left alone.
      for (const key of ['title', 'url', 'price', 'image', 'note'] as const) {
        if (form[key] === previous[key]) form[key] = current[key];
      }
      editing = current;
      formError = 'Желание уже изменилось. Проверь поля и сохрани ещё раз.';
    }
  }

  async function save(event: SubmitEvent) {
    event.preventDefault();
    if (saving || imageBusy) return;
    const active = list;
    const type = confirmation || modal;
    const item = editing;
    const target = wish;
    if (type === 'list' || type === 'wish') {
      if (!form.title?.trim()) {
        titleError = 'Без названия не сохранить';
        titleInput?.focus();
        return;
      }
      if (type === 'wish' && !preview?.validate()) return;
    }
    saving = true;
    if (sheet) sheetError = '';
    else formError = '';
    try {
      if (type === 'list') {
        const path = item ? `/lists/${item.id}` : '/lists';
        onShowList(await api<Wishlist>(path, item ? 'PATCH' : 'POST', form));
        notify(item ? 'Сохранено' : 'Список создан');
      } else if (type === 'wish' && active) {
        const path = `/lists/${active.id}/wishes${target ? `/${target.id}` : ''}`;
        const body = target ? { ...form, ifMatch: target } : form;
        onShowList(await api<Wishlist>(path, target ? 'PATCH' : 'POST', body), true);
        notify(target ? 'Сохранено' : 'Желание добавлено');
      } else if (type === 'deleteList' && active) {
        await api(`/lists/${active.id}`, 'DELETE');
        onDeleteList(active.id);
        notify('Список удалён');
      } else if (type === 'deleteWish' && active && target) {
        onShowList(await api<Wishlist>(`/lists/${active.id}/wishes/${target.id}`, 'DELETE'));
        notify('Желание удалено');
      } else if (type === 'reserve' && active && target) {
        const path = `/lists/${active.id}/wishes/${target.id}/reserve`;
        list = await api<Wishlist>(path, target.mine ? 'DELETE' : 'PUT', target.mine ? undefined : { date: form.date || '', utcOffsetMinutes: -new Date().getTimezoneOffset() });
        notify(target.mine ? 'Бронь снята — подарок снова свободен' : form.date ? 'Подарок за тобой · ' + formatDate(form.date) : 'Подарок за тобой');
      }
      confirmation = modal = '';
      haptic();
    } catch (error) {
      const message = error instanceof ApiError ? error.message : 'Не получилось сохранить: нет связи. Попробуй ещё раз.';
      if (sheet) sheetError = message;
      else formError = message;
      if (active && target && (type === 'reserve' || (type === 'wish' && error instanceof ApiError && error.status === 409))) {
        await refreshAfterConflict(active, target, type);
      }
      await tick();
      if (!sheet) errorPanel?.scrollIntoView({ block: 'center' });
    } finally {
      saving = false;
    }
  }
</script>

{#if isEditor}
  <form id="editor-form" class="screen__body" novalidate onsubmit={save}>
    <header class="head">
      <p class="eyebrow">{modal === 'list' && !editing ? 'Мои списки' : list?.title}</p>
      <h1 class="title title--md" bind:this={heading} tabindex="-1">{title}</h1>
    </header>
    {#if formError}
      <div bind:this={errorPanel}>
        <EditorNotice message={formError} alert>
          <button type="submit" class="btn btn--secondary btn--sm" disabled={saving || imageBusy}>Попробовать снова</button>
        </EditorNotice>
      </div>
    {/if}
    <fieldset class="stack editor-fields" style:gap={modal === 'wish' ? '22px' : '20px'} disabled={saving}>
      {#if modal === 'wish'}
        <PreviewEditor bind:this={preview} bind:form bind:busy={imageBusy} originalUrl={wish?.url} onPreviewTitle={value => { previewTitle = value; titleError = ''; }} />
      {/if}
      <div class="field">
        <label for="editor-title">Название</label>
        <input id="editor-title" class="input" required maxlength={modal === 'list' ? 72 : 120} autocomplete="off"
          placeholder={modal === 'list' ? 'Например, День рождения' : 'Что хочется'} bind:value={form.title} bind:this={titleInput}
          aria-invalid={!!titleError} aria-describedby={titleError ? 'editor-title-error' : undefined}
          oninput={() => { titleError = previewTitle = ''; }} />
        {#if titleError}<span class="err" id="editor-title-error">{titleError}</span>
        {:else if previewTitle && previewTitle === form.title}<span class="hint">Взяли со страницы товара — можно поправить.</span>{/if}
      </div>
      {#if modal === 'wish'}
        <div class="field">
          <label for="editor-price">Цена <span class="opt">· необязательно</span></label>
          <input id="editor-price" class="input" maxlength="48" autocomplete="off" placeholder="Например, 4 500 ₽" bind:value={form.price} />
          <span class="hint">Пиши с валютой: ₽, $, € — как удобно.</span>
        </div>
      {/if}
      <div class="field">
        <label for="editor-note">Заметка <span class="opt">· необязательно</span></label>
        <textarea id="editor-note" class="textarea" maxlength={modal === 'list' ? 240 : 600}
          placeholder={modal === 'list' ? 'Подсказка для друзей: размеры, цвета, что точно не дарить' : 'Размер, цвет, где купить'} bind:value={form.note}></textarea>
      </div>
    </fieldset>
    {#if editing}
      <div style:margin-top={modal === 'list' ? '12px' : undefined}>
        <button type="button" class="btn btn--danger" onclick={() => confirmation = modal === 'list' ? 'deleteList' : 'deleteWish'} disabled={saving || imageBusy}>
          <svg class="ic" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>
          {modal === 'list' ? 'Удалить список' : 'Удалить желание'}
        </button>
      </div>
    {/if}
  </form>
  <div class="bar">
    <button class="btn btn--primary btn--block btn--lg" type="submit" form="editor-form" aria-busy={saving} disabled={saving || imageBusy}>{saving ? 'Сохраняем…' : 'Сохранить'}</button>
  </div>
{/if}

{#if sheet && list}
  <ActionDialog type={sheet} {list} {wish} {saving} {shareLink} {notify} bind:date={form.date} error={sheetError} onSave={save} onDismiss={dismiss} />
{/if}

<style>
  .editor-fields { min-width: 0; margin: 0; padding: 0; border: 0; }
</style>
