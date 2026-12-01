<script lang="ts">
  import './hero.css';
  import './wishes.css';
  import Icon from '../../shared/Icon.svelte';
  import WishPhoto from './WishPhoto.svelte';
  import { countLabel, formatDate } from '../../shared/format.ts';
  import { openExternal } from '../../platform/telegram.ts';

  import type { ModalType, Wish, WishFilter, Wishlist } from '../../shared/types.ts';

  interface Props {
    list: Wishlist;
    filter: WishFilter;
    action: string;
    onFilter: (filter: WishFilter) => void;
    onCopyDemo: () => void;
    onOpen: (type: ModalType, item?: Wishlist | Wish) => void;
    onExample?: () => void;
    onHistory: () => void;
    onOutbound: (event: MouseEvent, wish: Wish) => void;
  }

  let { list, filter, action, onFilter, onCopyDemo, onOpen, onExample, onHistory, onOutbound }: Props = $props();

  const filters: { id: WishFilter; title: string }[] = [
    { id: 'all', title: 'Все' },
    { id: 'free', title: 'Свободные' },
    { id: 'reserved', title: 'В брони' },
  ];
  const cardImageSizes = '(max-width: 350px) calc(100vw - 34px), (max-width: 780px) 46vw, (max-width: 1216px) 30vw, 362px';
  const visible = $derived(filter === 'all' ? list.wishes : list.wishes.filter(wish =>
    filter === 'reserved' ? wish.reserved : !wish.reserved));
  const firstMediaId = $derived(visible.find(wish => wish.image)?.id);
</script>

<section class="hero" aria-labelledby="list-title">
  <div class="hero-content">
    <p class="hero-label"><span class="small-star"></span>{list.demo ? 'Демо-вишлист' : list.editable ? 'Мой вишлист' : 'Вишлист по ссылке'}</p>
    <h1 id="list-title">{list.title}</h1>
    {#if list.note || list.author}
      <p class="hero-note">{list.note || list.author}</p>
    {/if}
    <div class="hero-buttons">
      {#if list.editable}
        <button class="button primary" onclick={() => onOpen('wish')}><Icon name="plus" size={18} /> Добавить желание</button>
      {:else if list.demo}
        <button class="button primary" onclick={onCopyDemo} disabled={Boolean(action)}><Icon name="copy" size={17} /> Скопировать себе</button>
      {/if}
      <button class="button hero-outline" onclick={() => onOpen('share')}><Icon name="share" size={18} /> Поделиться</button>
      {#if list.editable}
        <button class="button hero-outline hero-icon" aria-label="Редактировать список" onclick={() => onOpen('list', list)}><Icon name="edit" size={18} /></button>
      {/if}
    </div>
  </div>
  <div class="hero-art" aria-hidden="true">
    <div class="orbit"></div>
    <span class="burst burst-main"></span><span class="burst burst-top"></span><span class="burst burst-low"></span>
    <span class="orbit-dot"></span><span class="orbit-dot second"></span>
  </div>
</section>

<section class="wishes" aria-labelledby="wishes-title">
  <div class="section-head">
    <div class="section-title"><h2 id="wishes-title">Желания</h2><span aria-label={countLabel(list.wishes.length)}>{list.wishes.length}</span></div>
    <div class="section-tools">
      {#if list.wishes.length}
        <div class="filters" aria-label="Фильтр желаний">
          {#each filters as option}
            <button class:current={filter === option.id} aria-pressed={filter === option.id} onclick={() => onFilter(option.id)}>{option.title}</button>
          {/each}
        </div>
      {/if}
      {#if list.editable}
        <button class="button outline history-button" onclick={onHistory}><Icon name="lists" size={17} /> История</button>
      {/if}
    </div>
  </div>

  {#if visible.length}
    <div class="wish-grid">
      {#each visible as wish (wish.id)}
        <article class="wish-card">
          <div class="wish-image">
            <WishPhoto image={wish.image} loading={wish.id === firstMediaId ? 'eager' : 'lazy'}
              priority={wish.id === firstMediaId ? 'high' : 'auto'} sizes={cardImageSizes} />
            {#if wish.reserved}<span class="reservation"><Icon name="check" size={15} /> {wish.mine ? 'Твоя бронь' : 'В брони'}</span>{/if}
          </div>
          <div class="wish-content">
            <h3><button class="wish-title-button" onclick={() => onOpen('details', wish)}>{wish.title}</button></h3>
            {#if wish.note}<p class="wish-note">{wish.note}</p>{/if}
            {#if wish.price}<p class="price">{wish.price}</p>{/if}
            {#if wish.date}<p class="booking-date">Дата подарка · <time datetime={wish.date}>{formatDate(wish.date)}</time></p>{/if}
            {#if wish.url || list.editable || (!list.demo && (!wish.reserved || wish.mine))}
              <div class="wish-actions">
                {#if wish.url}
                  <a class="button outline" href={wish.url} target="_blank" rel="noopener noreferrer" onclick={(event) => onOutbound(event, wish)}><Icon name="link" size={16} /> Открыть</a>
                {/if}
                {#if list.editable}
                  <button class="button outline card-edit" aria-label={`Редактировать «${wish.title}»`} onclick={() => onOpen('wish', wish)}><Icon name="edit" size={17} /></button>
                {:else if !list.demo && (!wish.reserved || wish.mine)}
                  <button class="button reserve-button" disabled={Boolean(action)} onclick={() => onOpen('reserve', wish)}>{wish.mine ? 'Снять бронь' : 'Забронировать'}</button>
                {/if}
              </div>
            {/if}
          </div>
        </article>
      {/each}
    </div>
  {:else}
    <div class="empty">
      <Icon name="gift" size={30} />
      <h3>{filter === 'reserved' ? 'Пока без брони' : filter === 'free' ? 'Свободных желаний нет' : 'В списке пока пусто'}</h3>
      {#if filter !== 'all'}
        <button class="text-button" onclick={() => onFilter('all')}>Все желания</button>
      {:else if list.editable}
        <button class="button outline" onclick={() => onOpen('wish')}><Icon name="plus" size={18} /> Добавить первое желание</button>
      {:else if list.demo && onExample}
        <button class="button outline" onclick={onExample}>Пример с подарками</button>
      {/if}
    </div>
  {/if}
  {#if list.source}
    <a class="source" href={list.source} target="_blank" rel="noopener noreferrer" onclick={(event) => openExternal(event, list.source)}><Icon name="link" size={15} /> Оригинал на Ohmywishes</a>
  {/if}
</section>

<style>
  .section-tools { display: flex; align-items: center; flex-wrap: wrap; gap: .5rem; }
  .wish-card { position: relative; }
  .wish-title-button::after { content: ""; position: absolute; inset: 0; }
  .wish-actions { position: relative; }
  .wish-title-button { padding: 0; border: 0; background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer; }
  .wish-title-button:hover { text-decoration: underline; text-underline-offset: .16em; }
  .booking-date { font-size: .875rem; }
  @media (max-width: 480px) {
    .section-tools { width: 100%; }
  }
</style>
