<script lang="ts">
  import './shell.css';
  import { onMount, tick } from 'svelte';
  import DesignChooser from '../features/appearance/DesignChooser.svelte';
  import { applyDesign, chooseDesign, initialDesign, resolveDesign, type Design } from '../features/appearance/preferences.ts';
  import Icon from '../shared/Icon.svelte';
  import ListsView from '../features/wishlists/ListsView.svelte';
  import WishlistView from '../features/wishlists/WishlistView.svelte';
  import { createHistory } from '../features/history/history.svelte.ts';
  import { api } from '../platform/api.ts';
  import { haptic, initTelegram, openExternal, requestBotWriteAccess, shareUrl } from '../platform/telegram.ts';
  import type { TelegramBackButton } from '../platform/telegram.ts';
  import type { HomeResponse, ListSummary, ModalType, Wish, WishFilter, Wishlist } from '../shared/types.ts';

  import { readRoute, pushRoute } from './navigation.ts';
  import type { Screen } from './navigation.ts';

  type EditorComponent = typeof import('../features/editor/Editor.svelte').default;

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
  let modal = $state<ModalType | ''>('');
  let resolvingDesign = $state(!initialDesign);
  let needsDesign = $state(false);
  const choosingDesign = $derived(needsDesign && !modal);
  let backButton = $state<TelegramBackButton>();
  let Editor = $state<EditorComponent>();
  let editor = $state<ReturnType<EditorComponent>>();
  let Timeline = $state<typeof import('../features/history/Timeline.svelte').default>();
  let modalRequest = 0;
  const listHistory = createHistory();

  const shareLink = $derived(list ? shareUrl(list.id, botUsername) : '');
  let routeId = $state<string>();
  const activeId = $derived(routeId || list?.id);

  function notify(message: string) {
    notice = message;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => notice = '', 3600);
  }

  async function load() {
    request?.abort();
    const { signal } = request = new AbortController();
    const target = readRoute();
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
    pushRoute(id, screen);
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
      const component = (await import('../features/history/Timeline.svelte')).default;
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

  function showList(result: Wishlist, resetFilter = false) {
    request?.abort();
    loading = false;
    list = result;
    remember(result);
    if (resetFilter) filter = 'all';
    if (result.id !== readRoute().id || view !== 'list') {
      updateUrl(result.id, 'list');
      view = 'list';
      filter = 'all';
      window.scrollTo(0, 0);
    }
  }

  function confirmDesign(design: Design) {
    chooseDesign(design);
    needsDesign = false;
    haptic();
  }

  onMount(() => {
    let mounted = true;
    void resolveDesign().then(design => {
      if (!mounted) return;
      if (design) applyDesign(design);
      else needsDesign = true;
      resolvingDesign = false;
    });
    const back = () => {
      if (choosingDesign) needsDesign = false;
      else if (modal) editor?.dismiss();
      else if (view !== 'list') navigate(activeId);
      else navigate(activeId, 'lists');
    };
    const cleanupTheme = initTelegram(button => {
      backButton = button;
      backButton?.onClick(back);
      requestBotWriteAccess();
    });
    window.addEventListener('popstate', load);
    void load();
    return () => {
      mounted = false;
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
    if (choosingDesign || modal || view !== 'list' || (list && !list.demo && !list.editable)) backButton.show();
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

  async function openModal(type: ModalType, item: Wishlist | Wish | null = null) {
    if (choosingDesign || resolvingDesign) return;
    const current = ++modalRequest;
    try {
      if (!Editor) {
        Editor = (await import('../features/editor/Editor.svelte')).default;
        await tick();
      }
      if (current === modalRequest) await editor?.open(type, item);
    } catch {
      notify('Не удалось открыть окно. Попробуй ещё раз.');
    }
  }

  function removeList(id: string) {
    personal = personal.filter(item => item.id !== id);
    list = null;
    navigate(personal[0]?.id || 'example', 'lists');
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
</script>

<header class="topbar">
  <div class="shell topbar-inner">
    <nav aria-label="Разделы">
      <button class:current={view !== 'lists'} aria-current={view !== 'lists' ? 'page' : undefined} onclick={() => navigate(activeId)}>
        <Icon name="grid" size={18} /> Вишлист
      </button>
      <button class:current={view === 'lists'} aria-current={view === 'lists' ? 'page' : undefined} onclick={() => navigate(activeId, 'lists')}>
        <Icon name="lists" size={18} /> Мои списки
      </button>
    </nav>
    {#if view === 'lists' || list?.editable || list?.demo || !list}
      <button class="button outline new-list" aria-label="Новый список" title="Новый список" disabled={loading || resolvingDesign} onclick={() => openModal('list')}>
        <Icon name="plus" size={18} /><span>Новый список</span>
      </button>
    {/if}
  </div>
</header>

<main class="shell">
  {#if loading || resolvingDesign}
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
      onLoadMore={listHistory.more} onRetry={listHistory.retry} onBack={() => navigate(activeId)} onShare={() => openModal('share')} />
  {:else if list}
    <WishlistView {list} {filter} {action} onFilter={(id) => { filter = id; haptic(); }}
      onCopyDemo={copyDemo} onOpen={openModal} onExample={() => navigate('example')}
      onHistory={openHistory} onOutbound={outbound} />
  {/if}
</main>

{#if Editor}
  <Editor bind:this={editor} bind:list bind:modal hasNativeBack={Boolean(backButton)} {shareLink} {notice} {notify}
    onShowList={showList} onDeleteList={removeList} onViewWish={wish => record(wish, 'view')} onOutbound={outbound} />
{/if}

{#if choosingDesign}
  <DesignChooser onChoose={confirmDesign} onDismiss={() => needsDesign = false} />
{/if}

{#if notice && modal !== 'share'}<div class="toast" role="status">{notice}</div>{/if}
