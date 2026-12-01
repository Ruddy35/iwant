<script lang="ts">
  import './collection.css';
  import Icon from '../../shared/Icon.svelte';
  import { countLabel } from '../../shared/format.ts';
  import type { ListSummary, Wishlist } from '../../shared/types.ts';
  import WishPhoto from './WishPhoto.svelte';

  interface Props {
    personal: ListSummary[];
    demos: Wishlist[];
    onNavigate: (id: string) => void;
    onCreate: () => void;
  }

  let { personal, demos, onNavigate, onCreate }: Props = $props();
  const visibleDemos = $derived(demos.filter(item => item.id !== 'demo'));
</script>

<section class="collection" aria-labelledby="collection-title">
  <header><h1 class="list-title" id="collection-title">Мои списки</h1></header>
  {#if personal.length}
    <ul class="collection-items" aria-label="Личные списки">
      {#each personal as item, index (item.id)}
        <li><button class="list-row" onclick={() => onNavigate(item.id)}>
          <span class="list-cover" aria-hidden="true"><Icon name="lists" size={24} /></span>
          <span class="list-index" aria-hidden="true">{String(index + 1).padStart(2, '0')}</span>
          <span class="list-copy"><strong>{item.title}</strong>{#if item.note}<span>{item.note}</span>{/if}</span>
          <span class="list-count">{countLabel(item.count)}</span>
        </button></li>
      {/each}
    </ul>
  {:else}
    <div class="empty compact">
      <h2>Здесь будут твои вишлисты</h2>
      <p>Собери желания и отправь ссылку друзьям. Они смогут выбрать и забронировать подарок.</p>
      <button class="text-button" onclick={onCreate}>Создать список</button>
    </div>
  {/if}
  {#if visibleDemos.length}
    <ul class="collection-demos" aria-label="Примеры вишлистов">
      {#each visibleDemos as demo (demo.id)}
        <li><button class="demo-row" onclick={() => onNavigate(demo.id)}>
          <span class="list-cover wish-image" aria-hidden="true"><WishPhoto image={demo.wishes.find(wish => wish.image)?.image} sizes="64px" /></span>
          <span class="list-copy"><strong>{demo.title}</strong><span>Демо · {countLabel(demo.wishes.length)}</span></span>
          <Icon name="chevron" size={18} />
        </button></li>
      {/each}
    </ul>
  {/if}
  <div class="list-primary-bar"><button class="button primary" onclick={onCreate}><Icon name="plus" size={18} /> Новый список</button></div>
</section>
