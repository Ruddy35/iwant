<script lang="ts">
  import './showcase.css';
  import { countLabel, formatDate } from '../../../shared/format.ts';
  import Icon from '../../../shared/Icon.svelte';
  import WishPhoto from '../WishPhoto.svelte';
  import FilterBar from './FilterBar.svelte';
  import ListActions from './ListActions.svelte';
  import WishActions from './WishActions.svelte';
  import WishlistEmpty from './WishlistEmpty.svelte';
  import WishlistSource from './WishlistSource.svelte';
  import type { ConceptProps } from './types.ts';

  let { list, visible, firstMediaId, filter, action, onFilter, onOpen, onHistory,
    onExample, onCopyDemo, onOutbound }: ConceptProps = $props();

  const guest = $derived(!list.editable && !list.demo);
  const freeCount = $derived(list.wishes.filter(wish => !wish.reserved).length);
</script>

<div class="showcase" class:guest aria-labelledby="list-title">
  <header class="showcase-heading">
    <div>
      <p class="showcase-meta">
        <span class="showcase-kind"><Icon name={list.demo ? 'gift' : list.editable ? 'lists' : 'link'} size={14} />
          {list.demo ? 'Демо-вишлист' : list.editable ? 'Мой вишлист' : 'Вишлист по ссылке'}
        </span>
        <span>{countLabel(list.wishes.length)}</span>
        {#if guest && list.wishes.length}<span>Свободно · {freeCount}</span>{/if}
      </p>
      <h1 id="list-title">{list.title}</h1>
      {#if list.note || list.author}<p class="showcase-description">{list.note || list.author}</p>{/if}
    </div>
    <ListActions {list} {action} {onOpen} {onCopyDemo} />
  </header>

  <section aria-label="Желания" class="showcase-catalog">
    <FilterBar {list} {filter} {onFilter} {onHistory} />
    {#if visible.length}
      <div class="showcase-grid">
        {#each visible as wish, index (wish.id)}
          <article class="wish-card" class:featured={index === 0} class:side-tile={index === 1 || index === 2}>
            <div class="wish-image">
              <WishPhoto image={wish.image} loading={wish.id === firstMediaId ? 'eager' : 'lazy'}
                priority={wish.id === firstMediaId ? 'high' : 'auto'}
                sizes={index === 0 ? '(max-width: 650px) 94vw, (max-width: 1216px) 53vw, 660px'
                  : '(max-width: 650px) 46vw, (max-width: 1216px) 29vw, 360px'} />
              <span class="showcase-status" class:booked={wish.reserved}>
                {wish.reserved ? (wish.mine ? 'Твоя бронь' : 'В брони') : 'Свободно'}
              </span>
            </div>
            <div class="showcase-caption">
              {#if wish.price}<p class="showcase-price">{wish.price}</p>{/if}
              <h2><button class="wish-title-button" onclick={() => onOpen('details', wish)}>{wish.title}</button></h2>
              {#if wish.note}<p class="showcase-note">{wish.note}</p>{/if}
              {#if wish.date}<p class="showcase-date">Дата подарка · <time datetime={wish.date}>{formatDate(wish.date)}</time></p>{/if}
              <WishActions {list} {wish} {action} {onOpen} {onOutbound} />
              <span class="showcase-arrow" aria-hidden="true"><Icon name="chevron" size={18} /></span>
            </div>
          </article>
        {/each}
      </div>
    {:else}
      <WishlistEmpty showAdd={false} {list} {filter} {onFilter} {onOpen} {onExample} />
    {/if}
    {#if list.source}<WishlistSource url={list.source} />{/if}
  </section>
</div>
