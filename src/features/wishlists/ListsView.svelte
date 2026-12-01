<script lang="ts">
  import './collection.css';
  import Icon from '../../shared/Icon.svelte';
  import { countLabel } from '../../shared/format.ts';

  import type { ListSummary, Wishlist } from '../../shared/types.ts';

  interface Props {
    personal: ListSummary[];
    demos: Wishlist[];
    onNavigate: (id: string) => void;
    onCreate: () => void;
  }

  let { personal, demos, onNavigate, onCreate }: Props = $props();
</script>

<section class="collection" aria-labelledby="collection-title">
  <div class="collection-heading"><h1 id="collection-title">Мои списки</h1><span>{personal.length}</span></div>
  <div class="collection-items">
    {#each personal as item (item.id)}
      <button class="list-row" onclick={() => onNavigate(item.id)}>
        <span class="list-icon"><Icon name="lists" /></span>
        <span class="list-copy"><strong>{item.title}</strong><span>{countLabel(item.count)}</span></span>
        <Icon name="chevron" />
      </button>
    {:else}
      <div class="empty compact">
        <Icon name="lists" size={28} /><h2>Здесь будут твои вишлисты</h2>
        <button class="button primary" onclick={onCreate}><Icon name="plus" /> Создать список</button>
      </div>
    {/each}
    {#each demos as demo (demo.id)}
      <button class="list-row demo-row" onclick={() => onNavigate(demo.id)}>
        <span class="list-icon"><Icon name="gift" /></span>
        <span class="list-copy"><strong>{demo.title}</strong><span>Демо · {countLabel(demo.wishes.length)}</span></span>
        <Icon name="chevron" />
      </button>
    {/each}
  </div>
</section>
