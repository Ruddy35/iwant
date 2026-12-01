<script lang="ts">
  import './showcase.css';
  import { countLabel } from '../../../shared/format.ts';
  import Icon from '../../../shared/Icon.svelte';
  import FilterBar from './FilterBar.svelte';
  import ListActions from './ListActions.svelte';
  import WishCard from './WishCard.svelte';
  import WishlistEmpty from './WishlistEmpty.svelte';
  import WishlistSource from './WishlistSource.svelte';
  import type { ConceptProps } from './types.ts';

  let { list, visible, firstMediaId, filter, action, onFilter, onOpen, onHistory,
    onExample, onCopyDemo, onOutbound }: ConceptProps = $props();

  const reserved = $derived(list.wishes.filter(wish => wish.reserved).length);
</script>

<section class="showcase" aria-labelledby="list-title">
  <header class="showcase-heading">
    <p class="list-eyebrow">{list.demo ? 'Пример вишлиста' : list.editable ? 'Мой вишлист' : (list.author || 'Вишлист по ссылке')}</p>
    <h1 id="list-title" class="list-title">{list.title}</h1>
    {#if list.note || (list.demo && list.author)}<p class="list-description">{list.note || list.author}</p>{/if}
    <p class="list-meta">{countLabel(list.wishes.length)} · {list.editable ? `${reserved} в брони` : `${list.wishes.length - reserved} свободно`}</p>
    <ListActions {list} {onOpen} {onHistory} />
  </header>

  {#if list.demo && list.wishes.length}
    <aside class="demo-notice"><Icon name="gift" size={18} /><p>В примере можно смотреть подарки и переходить в магазины. Скопируй список, чтобы менять его.</p></aside>
  {/if}
  {#if list.wishes.length}<FilterBar {list} {reserved} {filter} {onFilter} />{/if}
  {#if visible.length}
    <section class="showcase-grid" aria-label="Желания">
      {#each visible as { wish, position } (wish.id)}
        <WishCard {list} {wish} {position} eager={wish.id === firstMediaId} {action} {onOpen} {onOutbound} />
      {/each}
    </section>
  {:else}
    <WishlistEmpty {list} {filter} {onFilter} {onExample} />
  {/if}
  {#if list.source}<WishlistSource url={list.source} />{/if}
  {#if list.editable || list.demo}
    <div class="list-primary-bar">
      {#if list.editable}
        <button class="button primary" onclick={() => onOpen('wish')}><Icon name="plus" size={18} /> Добавить желание</button>
      {:else}
        <button class="button primary" onclick={onCopyDemo} disabled={Boolean(action)}><Icon name="copy" size={18} /> Скопировать себе</button>
      {/if}
    </div>
  {/if}
</section>
