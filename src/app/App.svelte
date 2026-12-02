<script lang="ts">
  import './shell.css';
  import { onMount, tick } from 'svelte';
  import DesignChooser from '../features/appearance/DesignChooser.svelte';
  import { applyDesign, chooseDesign, initialDesign, resolveDesign, type Design } from '../features/appearance/preferences.ts';
  import ListsView from '../features/wishlists/ListsView.svelte';
  import WishlistView from '../features/wishlists/WishlistView.svelte';
  import WishDetail from '../features/wishlists/WishDetail.svelte';
  import { createHistory } from '../features/history/history.svelte.ts';
  import { api } from '../platform/api.ts';
  import { ApiError } from '../platform/api-error.ts';
  import { haptic, inTelegram, initTelegram, openExternal, requestBotWriteAccess, shareUrl, type TelegramBackButton } from '../platform/telegram.ts';
  import type { HomeResponse, ListSummary, ModalType, Wish, WishFilter, Wishlist } from '../shared/types.ts';
  import { backAction, backRoute, handleLayerPop, initNavigation, pushRoute, readRoute, replaceRoute, syncBackLayer,
    type Route, type Screen } from './navigation.ts';

  type EditorComponent = typeof import('../features/editor/Editor.svelte').default;

  let route = $state.raw<Route>(readRoute());
  let list = $state.raw<Wishlist | null>(null);
  let personal = $state.raw<ListSummary[]>([]);
  let demos = $state.raw<Wishlist[]>([]);
  let filter = $state<WishFilter>('all');
  let filterOnReturn: WishFilter | undefined;
  let botUsername = $state('');
  let loading = $state(true);
  let pageError = $state('');
  let notFound = $state(false);
  let notice = $state('');
  let noticeTimer: ReturnType<typeof setTimeout>;
  let request: AbortController | undefined;
  let action = $state('');
  let modal = $state<ModalType | ''>('');
  let formHeading = $state('');
  let design = $state(initialDesign ?? 'glam');
  let resolvingDesign = $state(!initialDesign);
  let choosingDesign = $state(false);
  let backButton = $state<TelegramBackButton>();
  let reorderOpen = $state(false);
  let giftMenuOpen = $state(false);
  let reservationIssue = $state<{ wishId: string; message: string }>();
  let wishlistView = $state<ReturnType<typeof WishlistView>>();
  let Editor = $state<EditorComponent>();
  let editor = $state<ReturnType<EditorComponent>>();
  let Timeline = $state<typeof import('../features/history/Timeline.svelte').default>();
  let modalRequest = 0;
  let viewport: HTMLDivElement;
  let appbar: HTMLElement;
  let hasBackground = $state(false);
  let showShortTitle = $state(false);
  const listHistory = createHistory();

  const shareLink = $derived(list ? shareUrl(list.id, botUsername) : '');
  const detail = $derived(route.view === 'detail' ? list?.wishes.find(wish => wish.id === route.wishId) : undefined);
  const showingForm = $derived(modal === 'list' || modal === 'wish');
  const overlay = $derived(Boolean(choosingDesign || modal || giftMenuOpen));
  const canGoBack = $derived(backAction(route, { overlay, ordering: reorderOpen }) !== 'close');
  const shortTitle = $derived(showingForm ? formHeading : route.view === 'lists' ? 'Мои списки'
    : route.view === 'history' ? 'История' : detail?.title || list?.title || '');

  function notify(message: string) {
    notice = message;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => notice = '', 3600);
  }

  function updateHeader() {
    const heading = viewport?.querySelector('.screen__body h1');
    const bottom = appbar?.getBoundingClientRect().bottom;
    hasBackground = Boolean(viewport && viewport.scrollTop > 2);
    showShortTitle = Boolean(hasBackground && heading && bottom !== undefined && heading.getBoundingClientRect().bottom < bottom + 4);
  }

  function resetScroll() {
    if (viewport) viewport.scrollTop = 0;
    hasBackground = showShortTitle = false;
  }

  async function load(force = false) {
    request?.abort();
    const { signal } = request = new AbortController();
    const before = route;
    const target = readRoute();
    const id = target.id === 'demo' ? 'example' : target.id;
    const sameList = Boolean(list && id === list.id && !pageError && before.view !== 'lists');
    route = target;
    loading = !sameList || force;
    pageError = '';
    notFound = false;
    filter = filterOnReturn ?? 'all';
    filterOnReturn = undefined;
    reservationIssue = undefined;
    resetScroll();
    listHistory.abort();

    try {
      if (target.view === 'lists' || !sameList || force) {
        const query = new URLSearchParams();
        if (target.view !== 'lists') query.set('include', 'list');
        if (id) query.set('list', id);
        const home = await api<HomeResponse>('/home?' + query, 'GET', undefined, signal);
        if (signal.aborted) return;
        personal = home.lists;
        demos = home.demos;
        botUsername = home.botUsername;
        list = home.selected ?? null;
      }
      if (target.view === 'history') {
        if (!list?.editable) {
          // History is private. The endpoint also enforces ownership independently.
          replaceRoute(target.id, 'list');
          route = readRoute();
        } else {
          listHistory.open(list.id);
          loading = !Timeline;
          if (!Timeline) {
            const component = (await import('../features/history/Timeline.svelte')).default;
            if (!signal.aborted) Timeline = component;
          }
        }
      }
      if (target.view === 'detail') {
        const wish = list?.wishes.find(item => item.id === target.wishId);
        if (wish) record(wish, 'view');
        else notFound = true;
      }
      if (target.view === 'list' && !list) notFound = true;
    } catch (error) {
      if (!signal.aborted) {
        notFound = error instanceof ApiError && error.status === 404;
        if (!notFound) pageError = error instanceof Error ? error.message : 'Не удалось открыть вишлист.';
      }
    } finally {
      if (!signal.aborted) loading = false;
    }
  }

  function navigate(id?: string, screen: Screen = 'list', wishId?: string) {
    if (!loading && !pageError && !notFound && route.view === screen && route.id === id && route.wishId === wishId) return;
    pushRoute(id, screen, wishId);
    void load();
  }

  function remember(result: Wishlist) {
    if (!result.editable) return;
    const summary = { id: result.id, title: result.title, note: result.note, count: result.wishes.length,
      cover: result.wishes.find(wish => wish.image)?.image || '' };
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

    if (route.view === 'lists' || result.id !== route.id) {
      pushRoute(result.id, 'list');
      route = readRoute();
      resetScroll();
    } else if (route.view === 'detail' && !result.wishes.some(wish => wish.id === route.wishId)) {
      replaceRoute(result.id, 'list');
      route = readRoute();
      resetScroll();
    }
  }

  function setDesign(next: Design) {
    design = next;
    applyDesign(next);
  }

  function confirmDesign(next: Design) {
    design = next;
    chooseDesign(next);
    choosingDesign = false;
    haptic();
  }

  function onBack() {
    switch (backAction(route, { overlay, ordering: reorderOpen })) {
      case 'overlay':
        if (choosingDesign) choosingDesign = false;
        else if (modal) editor?.dismiss();
        else wishlistView?.dismissMenu();
        break;
      case 'ordering': wishlistView?.cancelOrder(); break;
      case 'parent': backRoute(); break;
    }
  }

  function onPopState() {
    if (!handleLayerPop(onBack)) void load();
  }

  onMount(() => {
    let mounted = true;
    initNavigation();
    void resolveDesign().then(next => {
      if (!mounted) return;
      if (next) setDesign(next);
      else choosingDesign = true;
      resolvingDesign = false;
    });
    const cleanupTheme = initTelegram(button => {
      backButton = button;
      button?.onClick(onBack);
      requestBotWriteAccess();
    });
    window.addEventListener('popstate', onPopState);
    void load();
    return () => {
      mounted = false;
      cleanupTheme();
      backButton?.offClick(onBack);
      backButton?.hide();
      request?.abort();
      listHistory.abort();
      window.removeEventListener('popstate', onPopState);
      clearTimeout(noticeTimer);
    };
  });

  $effect(() => { syncBackLayer(overlay || reorderOpen); });
  $effect(() => {
    if (canGoBack) backButton?.show();
    else backButton?.hide();
  });

  function record(wish: Wish, type: 'view' | 'outbound') {
    if (list && !list.demo && !list.editable) {
      void api('/lists/' + list.id + '/wishes/' + wish.id + '/' + type, 'POST').catch(() => {});
    }
  }

  function outbound(event: MouseEvent, wish: Wish) {
    record(wish, 'outbound');
    openExternal(event, wish.url);
  }

  async function openModal(type: ModalType, item: Wishlist | Wish | null = null) {
    if (choosingDesign || resolvingDesign) return;
    if (type === 'details' && list && item && 'price' in item) {
      navigate(route.id ?? list.id, 'detail', item.id);
      return;
    }
    const current = ++modalRequest;
    const at = route;
    try {
      if (!Editor) {
        Editor = (await import('../features/editor/Editor.svelte')).default;
        await tick();
      }
      if (current !== modalRequest || at !== route) return;
      if (type === 'list') formHeading = item ? 'Изменить список' : 'Новый список';
      if (type === 'wish') formHeading = item ? 'Изменить желание' : 'Новое желание';
      if (type === 'list' || type === 'wish') resetScroll();
      if (type === 'reserve') reservationIssue = undefined;
      await editor?.open(type, item);
    } catch {
      notify('Не удалось открыть окно. Попробуй ещё раз.');
    }
  }

  function removeList(id: string) {
    personal = personal.filter(item => item.id !== id);
    list = null;
    navigate(undefined, 'lists');
  }

  function freeWishes() {
    filterOnReturn = 'free';
    backRoute();
  }

  async function copyDemo() {
    if (action || !list?.demo) return;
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

<div class={'iw t-' + design} class:in-telegram={inTelegram}>
  <div class="viewport" bind:this={viewport} onscroll={updateHeader}>
    <main class="screen" class:has-bg={hasBackground} class:is-scrolled={showShortTitle}>
      <header class="appbar" bind:this={appbar} aria-hidden="true">
        <div class="appbar__bg"></div>
        <div class="appbar__title">{shortTitle}</div>
      </header>
      {#if canGoBack && !backButton && !modal && !choosingDesign && !giftMenuOpen}
        <button type="button" class="btn btn--text btn--sm web-back" onclick={onBack}>‹ Назад</button>
      {:else if showingForm && !backButton}
        <button type="button" class="btn btn--text btn--sm web-back" onclick={onBack}>‹ Назад</button>
      {/if}

      {#if !showingForm}
        {#if loading || resolvingDesign}
          <div class="screen__body"><div class="empty" role="status">Загружаем вишлист</div></div>
        {:else if notFound || pageError}
          <div class="screen__body">
            <div class="empty not-found">
              <h1 class="title title--md" tabindex="-1">{notFound ? 'Список не найден' : pageError}</h1>
              {#if notFound}<p>Возможно, его удалили или ссылка пришла не целиком.</p>{/if}
              <div class="stack">
                <button class="btn btn--primary btn--block btn--lg" type="button" onclick={() => navigate(undefined, 'lists')}>Мои списки</button>
                <button class="btn btn--secondary btn--block" type="button" onclick={notFound ? () => navigate('example') : () => load(true)}>
                  {notFound ? 'Посмотреть пример' : 'Попробовать снова'}
                </button>
              </div>
            </div>
          </div>
        {:else if route.view === 'lists'}
          <ListsView {personal} {demos} onNavigate={navigate} onCreate={() => openModal('list')} />
        {:else if route.view === 'history' && list?.editable && Timeline}
          <Timeline {...listHistory.state} listTitle={list.title} onActor={listHistory.filter}
            onLoadMore={listHistory.more} onRetry={listHistory.retry} onShare={() => openModal('share')} />
        {:else if list && detail}
          <WishDetail {list} wish={detail} onOpen={openModal} onOutbound={outbound} onFreeWishes={freeWishes} {reservationIssue} />
        {:else if list}
          {#key list.id}
            <WishlistView bind:this={wishlistView} {list} {filter} {action} {reservationIssue}
              onFilter={next => { filter = next; haptic(); }} onCopyDemo={copyDemo} onOpen={openModal}
              onExample={() => navigate('example')} onHistory={() => navigate(route.id ?? list?.id, 'history')} onOutbound={outbound}
              onOrderSaved={showList} onOrderModeChange={active => reorderOpen = active}
              onMenuChange={open => giftMenuOpen = open} {notify} />
          {/key}
        {/if}
      {/if}

      {#if Editor}
        <Editor bind:this={editor} bind:list bind:modal hasNativeBack={Boolean(backButton)} {shareLink} {notice} {notify}
          onShowList={showList} onDeleteList={removeList} onViewWish={wish => record(wish, 'view')} onOutbound={outbound}
          onReservationConflict={(wishId, message) => reservationIssue = { wishId, message }} />
      {/if}
    </main>
  </div>

  {#if choosingDesign}
    <DesignChooser onChoose={confirmDesign} onDismiss={() => choosingDesign = false} />
  {/if}
  {#if notice && modal !== 'share'}<div class="toast is-on" role="status">{notice}</div>{/if}
</div>
