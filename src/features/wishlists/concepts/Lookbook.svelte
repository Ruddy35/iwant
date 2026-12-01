<script lang="ts">
  import Icon from '../../../shared/Icon.svelte';
  import { countLabel, formatDate } from '../../../shared/format.ts';
  import WishPhoto from '../WishPhoto.svelte';
  import FilterBar from './FilterBar.svelte';
  import ListActions from './ListActions.svelte';
  import WishActions from './WishActions.svelte';
  import WishlistEmpty from './WishlistEmpty.svelte';
  import WishlistSource from './WishlistSource.svelte';
  import type { ConceptProps } from './types.ts';
  import './lookbook.css';

  let { list, visible, firstMediaId, filter, action, onCopyDemo, onFilter, onOpen,
    onExample, onHistory, onOutbound }: ConceptProps = $props();
</script>

<div class="lookbook">
  <section class="lookbook-cover" aria-labelledby="list-title">
    <div class="lookbook-cover-inner">
      <p class="lookbook-byline">{list.demo ? 'Демо-вишлист' : list.editable ? 'Мой вишлист' : 'Вишлист по ссылке'}</p>
      <h1 id="list-title">{list.title}</h1>
      {#if list.note || list.author}<p class="lookbook-intro">{list.note || list.author}</p>{/if}
      <ListActions {list} {action} {onCopyDemo} {onOpen} />
    </div>
  </section>

  <section class="lookbook-collection" aria-labelledby="wishes-title">
    <header class="lookbook-heading">
      <h2 id="wishes-title">Желания<sup aria-label={countLabel(list.wishes.length)}>{list.wishes.length}</sup></h2>
      <FilterBar {list} {filter} {onFilter} {onHistory} />
    </header>

    {#if visible.length}
      <div class="lookbook-stories">
        {#each visible as wish (wish.id)}
          <article class="wish-card">
            <div class="wish-image">
              <WishPhoto image={wish.image} loading={wish.id === firstMediaId ? 'eager' : 'lazy'}
                priority={wish.id === firstMediaId ? 'high' : 'auto'}
                sizes="(max-width: 650px) 100vw, (max-width: 1216px) 57vw, 680px" />
              {#if wish.reserved}
                <span class="lookbook-booked"><Icon name="check" size={14} /> {wish.mine ? 'Твоя бронь' : 'В брони'}</span>
              {/if}
            </div>
            <div class="lookbook-caption">
              <h3>
                <button class="wish-title-button" onclick={() => onOpen('details', wish)}>
                  {wish.title}<Icon name="chevron" size={19} />
                </button>
              </h3>
              {#if wish.note}<p class="lookbook-note">{wish.note}</p>{/if}
              {#if wish.price}<p class="lookbook-price">{wish.price}</p>{/if}
              {#if wish.date}<p class="lookbook-date">Дата подарка · <time datetime={wish.date}>{formatDate(wish.date)}</time></p>{/if}
              <WishActions {list} {wish} {action} {onOpen} {onOutbound} />
            </div>
          </article>
        {/each}
      </div>
    {:else}
      <WishlistEmpty {list} {filter} {onFilter} {onOpen} {onExample} />
    {/if}
    <WishlistSource url={list.source} />
  </section>
</div>
