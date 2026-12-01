<script lang="ts">
  import { onMount, tick } from 'svelte';
  import Icon from './Icon.svelte';
  import ListsView from './ListsView.svelte';
  import WishlistView from './WishlistView.svelte';
  import { createHistory } from './history.svelte.ts';
  import { api, haptic, initTelegram, inTelegram, openExternal, shareUrl, telegram, telegramStartParam } from './telegram.ts';
  import type { TelegramBackButton } from './telegram.ts';
  import type { EditorForm, HomeResponse, ListSummary, ModalType, Wish, WishFilter, Wishlist } from './types.ts';

  type Screen = 'list' | 'lists' | 'history';
  type ModalItem = Wishlist | Wish;

  let list = $state.raw<Wishlist | null>(null);
  let personal = $state.raw<ListSummary[]>([]);
  let demos = $state.raw<Wishlist[]>([]);
  let view = $state<Screen>('list');
  let filter = $state<WishFilter>('all');
  let botUsername = $state('');
  let loading = $state(true);
  let pageError = $state('');
  let notice = $state('');
  let noticeTimer: ReturnType<typeof setTimeout>;
  let request: AbortController | undefined;
  let action = $state('');
  let dialog = $state<HTMLDialogElement | null>(null);
  let modal = $state<ModalType | ''>('');
  let editing = $state<ModalItem | null>(null);
  let form = $state<EditorForm>({});
  let formError = $state('');
  let saving = $state(false);
  let backButton = $state<TelegramBackButton>();
  let ActionDialog = $state<typeof import('./ActionDialog.svelte').default>();
  let Timeline = $state<typeof import('./Timeline.svelte').default>();
  let modalRequest = 0;
  const listHistory = createHistory();

  const shareLink = $derived(list ? shareUrl(list.id, botUsername) : '');
  let routeId = $state<string>();
  const activeId = $derived(routeId || list?.id);

  function localDate() {
    const now = new Date();
    return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  }

  function notify(message: string) {
    notice = message;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => notice = '', 3600);
  }

  function route(): { id: string | undefined; view: Screen } {
    const params = new URLSearchParams(location.search);
    const startParam = telegramStartParam || params.get('tgWebAppStartParam') || '';
    const id = params.has('list') ? params.get('list') || undefined : startParam.match(/^list_(demo|example|[a-f\d-]{36})$/)?.[1];
    const screen = params.get('view');
    return { id, view: screen === 'lists' || screen === 'history' ? screen : 'list' };
  }

  async function load() {
    request?.abort();
    const { signal } = request = new AbortController();
    const target = route();
    routeId = target.id;
    loading = true;
    pageError = '';
    filter = 'all';
    view = target.view;
    if (target.view !== 'history') listHistory.abort();

    const query = new URLSearchParams();
    if (target.view !== 'lists') query.set('include', target.view);
    if (target.id) query.set('list', target.id);

    try {
      const home = await api<HomeResponse>(`/home?${query}`, 'GET', undefined, signal);
      if (signal.aborted) return;
      personal = home.lists;
      demos = home.demos;
      botUsername = home.botUsername;
      if (target.view === 'lists') return;
      list = home.selected ?? null;
      if (target.view === 'history' && list?.editable) await loadHistory(list.id, signal);
      else if (target.view === 'history') view = 'list';
    } catch (error) {
      if (!signal.aborted) pageError = error instanceof Error ? error.message : 'Не удалось открыть вишлист.';
    } finally {
      if (!signal.aborted) loading = false;
    }
  }

  function updateUrl(id: string | undefined, screen: Screen) {
    const url = new URL(location.href);
    url.searchParams.set('list', id || '');
    if (screen !== 'list') url.searchParams.set('view', screen);
    else url.searchParams.delete('view');
    if (url.href !== location.href) history.pushState({}, '', url);
    routeId = id;
  }

  function navigate(id?: string, screen: Screen = 'list') {
    if (!loading && !pageError && view === screen && list?.id === id) return;
    updateUrl(id, screen);
    window.scrollTo(0, 0);
    void load();
  }

  async function loadHistory(id: string, signal: AbortSignal) {
    listHistory.open(id);
    if (!Timeline) {
      const component = (await import('./Timeline.svelte')).default;
      if (!signal.aborted) Timeline = component;
    }
  }

  async function openHistory() {
    if (!list?.editable) return;
    const id = list.id;
    request?.abort();
    const { signal } = request = new AbortController();
    updateUrl(id, 'history');
    view = 'history';
    window.scrollTo(0, 0);
    loading = !Timeline;
    try {
      await loadHistory(id, signal);
    } catch (error) {
      if (!signal.aborted) pageError = error instanceof Error ? error.message : 'Не удалось открыть историю.';
    } finally {
      if (!signal.aborted) loading = false;
    }
  }

  function remember(result: Wishlist) {
    if (!result.editable) return;
    const summary = { id: result.id, title: result.title, note: result.note, count: result.wishes.length };
    personal = personal.some(item => item.id === result.id)
      ? personal.map(item => item.id === result.id ? summary : item)
      : [summary, ...personal];
  }

  function showList(result: Wishlist) {
    request?.abort();
    loading = false;
    list = result;
    remember(result);
    if (result.id !== route().id || view !== 'list') {
      updateUrl(result.id, 'list');
      view = 'list';
      filter = 'all';
      window.scrollTo(0, 0);
    }
  }

  onMount(() => {
    const back = () => {
      if (modal) dismiss();
      else if (view !== 'list') navigate(activeId);
      else navigate(activeId, 'lists');
    };
    const cleanupTheme = initTelegram(button => {
      backButton = button;
      backButton?.onClick(back);
    });
    window.addEventListener('popstate', load);
    void load();
    return () => {
      cleanupTheme();
      backButton?.offClick(back);
      backButton?.hide();
      request?.abort();
      listHistory.abort();
      window.removeEventListener('popstate', load);
      clearTimeout(noticeTimer);
    };
  });

  $effect(() => {
    if (!backButton) return;
    if (modal || view !== 'list' || (list && !list.demo && !list.editable)) backButton.show();
    else backButton.hide();
  });

  function record(wish: Wish, type: 'view' | 'outbound') {
    if (list && !list.demo && !list.editable) {
      void api(`/lists/${list.id}/wishes/${wish.id}/${type}`, 'POST').catch(() => {});
    }
  }

  function outbound(event: MouseEvent, wish: Wish) {
    record(wish, 'outbound');
    openExternal(event, wish.url);
  }

  async function openModal(type: ModalType, item: ModalItem | null = null) {
    if (saving) return;
    const current = ++modalRequest;
    try {
      if (!ActionDialog) ActionDialog = (await import('./ActionDialog.svelte')).default;
      if (current !== modalRequest) return;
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
      if (type === 'details' && item && 'price' in item) record(item, 'view');
    } catch {
      notify('Не удалось открыть окно. Попробуй ещё раз.');
    }
  }

  function dismiss() {
    if (!saving) dialog?.close();
  }

  async function save(event: SubmitEvent) {
    event.preventDefault();
    if (saving) return;
    const active = list;
    const type = modal;
    const item = editing;
    const wish = item && 'price' in item ? item : null;
    saving = true;
    formError = '';
    try {
      if (type === 'list') {
        const path = item ? `/lists/${item.id}` : '/lists';
        showList(await api<Wishlist>(path, item ? 'PATCH' : 'POST', form));
        notify(item ? 'Список обновлён' : 'Список создан');
      } else if (type === 'wish' && active) {
        const path = `/lists/${active.id}/wishes${wish ? `/${wish.id}` : ''}`;
        showList(await api<Wishlist>(path, wish ? 'PATCH' : 'POST', form));
        filter = 'all';
        notify(wish ? 'Желание обновлено' : 'Желание добавлено');
      } else if (type === 'deleteList' && active) {
        await api(`/lists/${active.id}`, 'DELETE');
        personal = personal.filter(item => item.id !== active.id);
        list = null;
        navigate(personal[0]?.id || 'example', 'lists');
        notify('Список удалён');
      } else if (type === 'deleteWish' && active && wish) {
        showList(await api<Wishlist>(`/lists/${active.id}/wishes/${wish.id}`, 'DELETE'));
        notify('Желание удалено');
      } else if (type === 'reserve' && active && wish) {
        const path = `/lists/${active.id}/wishes/${wish.id}/reserve`;
        list = await api<Wishlist>(path, wish.mine ? 'DELETE' : 'PUT', wish.mine ? undefined : { date: form.date || '' });
        notify(wish.mine ? 'Бронь снята' : 'Подарок забронирован');
      }
      dialog?.close();
      haptic();
    } catch (error) {
      formError = error instanceof Error ? error.message : 'Не удалось сохранить изменения.';
      if (type === 'reserve' && active) {
        const fresh = await api<Wishlist>(`/lists/${active.id}?record=0`).catch(() => null);
        if (fresh) list = fresh;
      }
    } finally {
      saving = false;
    }
  }

  async function copyDemo() {
    if (action || !list) return;
    action = 'copy';
    try {
      showList(await api<Wishlist>('/lists', 'POST', { copyDemo: true, demoId: list.id }));
      notify('Копия в «Моих списках»');
      haptic();
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Не удалось скопировать список.');
    } finally {
      action = '';
    }
  }

  async function copyLink(input: HTMLInputElement) {
    try {
      await navigator.clipboard.writeText(shareLink);
      notify('Ссылка скопирована');
    } catch {
      input.select();
      if (document.execCommand('copy')) notify('Ссылка скопирована');
      else notify('Скопируй выделенную ссылку');
    }
  }

  function sendLink() {
    if (!list) return;
    const url = `https://t.me/share/url?url=${encodeURIComponent(shareLink)}&text=${encodeURIComponent(list.title)}`;
    if (inTelegram && telegram?.openTelegramLink) telegram.openTelegramLink(url);
    else window.open(url, '_blank', 'noopener,noreferrer');
  }
</script>

<header class="topbar">
  <div class="shell topbar-inner">
    <button class="brand" type="button" aria-label="Хочу" onclick={() => navigate(activeId)}>
      <img src="/mark.svg" alt="" width="37" height="37" /> <span>хочу<span class="brand-dot">.</span></span>
    </button>
    <nav aria-label="Разделы">
      <button class:current={view !== 'lists'} aria-current={view !== 'lists' ? 'page' : undefined} onclick={() => navigate(activeId)}>Вишлист</button>
      <button class:current={view === 'lists'} aria-current={view === 'lists' ? 'page' : undefined} onclick={() => navigate(activeId, 'lists')}>Мои списки</button>
    </nav>
    <button class="button outline new-list" disabled={loading} onclick={() => openModal('list')}><Icon name="plus" size={18} /> <span>Новый список</span></button>
  </div>
</header>

<main class="shell">
  {#if loading}
    <div class="loading" role="status"><span></span> Загружаем вишлист</div>
  {:else if pageError}
    <div class="empty">
      <Icon name="gift" size={30} />
      <h1>{pageError}</h1>
      <button class="button outline" onclick={() => navigate('example')}>Открыть демо</button>
      <button class="text-button" onclick={load}>Попробовать снова</button>
    </div>
  {:else if view === 'lists'}
    <ListsView {personal} {demos} onNavigate={navigate} onCreate={() => openModal('list')} />
  {:else if view === 'history' && list?.editable && Timeline}
    <Timeline {...listHistory.state} listTitle={list.title} onActor={listHistory.filter}
      onLoadMore={listHistory.more} onRetry={listHistory.retry} onBack={() => navigate(activeId)} />
  {:else if list}
    <WishlistView {list} {filter} {action} onFilter={(id) => { filter = id; haptic(); }}
      onCopyDemo={copyDemo} onOpen={openModal} onExample={() => navigate('example')}
      onHistory={openHistory} onOutbound={outbound} />
  {/if}
</main>

{#if ActionDialog}
  <ActionDialog bind:dialog bind:form {modal} {editing} {formError} {saving} {shareLink} {notice}
  today={localDate()} onDismiss={dismiss} onClose={() => modal = ''} onSave={save} onOpen={openModal}
  onCopyLink={copyLink} onSendLink={sendLink} onOutbound={outbound}
  editable={Boolean(list?.editable)} demo={Boolean(list?.demo)} />
{/if}

{#if notice && modal !== 'share'}<div class="toast" role="status">{notice}</div>{/if}
