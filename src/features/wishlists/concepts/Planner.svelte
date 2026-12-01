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
  import './planner.css';

  let props: ConceptProps = $props();
  const list = $derived(props.list);
  const reservedCount = $derived(list.wishes.filter(wish => wish.reserved).length);
</script>

<div class="wishlist-planner wishlist-layout">
  <aside class="planner-overview" aria-labelledby="list-title">
    <header class="planner-title">
      <div class="planner-label"><Icon name="lists" size={17} /> {list.demo ? 'Демо-вишлист' : list.editable ? 'Мой вишлист' : 'Вишлист по ссылке'}</div>
      <h1 id="list-title">{list.title}</h1>
      {#if list.note || list.author}<p>{list.note || list.author}</p>{/if}
    </header>
    <dl class="planner-stats" aria-label="Состояние списка">
      <div><dt>Всего</dt><dd>{list.wishes.length}</dd></div>
      <div><dt>Свободно</dt><dd>{list.wishes.length - reservedCount}</dd></div>
      <div><dt>В брони</dt><dd>{reservedCount}</dd></div>
    </dl>
    <ListActions {list} action={props.action} onCopyDemo={props.onCopyDemo} onOpen={props.onOpen} />
  </aside>

  <section class="planner-board" aria-labelledby="wishes-title">
    <header class="planner-toolbar">
      <div class="planner-board-title"><h2 id="wishes-title">Желания</h2><span aria-label={countLabel(props.visible.length)}>{props.visible.length}</span></div>
      <FilterBar {list} filter={props.filter} onFilter={props.onFilter} onHistory={props.onHistory} />
    </header>
    {#if props.visible.length}
      <div class="planner-columns" aria-hidden="true"><span>Подарок</span><span>Цена</span><span>Состояние</span></div>
      <ul class="planner-rows" aria-label="Список подарков">
        {#each props.visible as wish (wish.id)}
          <li class="wish-card planner-row">
            <div class="planner-item">
              <div class="wish-image planner-thumbnail"><WishPhoto image={wish.image}
                loading={wish.id === props.firstMediaId ? 'eager' : 'lazy'} sizes="56px" /></div>
              <div class="planner-item-text">
                <h3><button class="wish-title-button" onclick={() => props.onOpen('details', wish)}>{wish.title}</button></h3>
                {#if wish.note}<p>{wish.note}</p>{/if}
                {#if wish.date}<time datetime={wish.date}>{formatDate(wish.date)}</time>{/if}
              </div>
            </div>
            <span class="planner-price">{wish.price || '—'}</span>
            <span class="planner-status" class:reserved={wish.reserved}>{wish.mine ? 'Твоя бронь' : wish.reserved ? 'В брони' : 'Свободно'}</span>
            <WishActions {list} {wish} action={props.action} onOpen={props.onOpen} onOutbound={props.onOutbound} />
          </li>
        {/each}
      </ul>
    {:else}
      <WishlistEmpty {list} filter={props.filter} onFilter={props.onFilter} onOpen={props.onOpen} onExample={props.onExample} />
    {/if}
    <WishlistSource url={list.source} />
  </section>
</div>
