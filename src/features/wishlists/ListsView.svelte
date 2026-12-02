<script lang="ts">
  import { countLabel } from '../../shared/format.ts';
  import type { ListSummary, Wishlist } from '../../shared/types.ts';
  import WishBar from './WishBar.svelte';
  import WishIcon from './WishIcon.svelte';
  import WishPhoto from './WishPhoto.svelte';

  interface Props {
    personal: (ListSummary & { cover?: string })[];
    demos: Wishlist[];
    onNavigate: (id: string) => void;
    onCreate: () => void;
  }

  let { personal, demos, onNavigate, onCreate }: Props = $props();

  function open(event: MouseEvent, id: string) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    onNavigate(id);
  }
</script>

<div class="screen__body">
  <header class="head"><p class="eyebrow">IWant</p><h1 class="title" tabindex="-1">Мои списки</h1></header>
  {#if !personal.length}
    <div class="empty"><h2 class="title title--md">Здесь будут твои вишлисты</h2><p>Собери желания в список и отправь ссылку друзьям — они смогут забронировать подарок.</p></div>
  {/if}
  <ul class="lists" aria-label="Личные списки">
    {#each personal as item, index (item.id)}
      <li><a class="list-row" data-idx={String(index + 1).padStart(2, '0')} href={'?list=' + item.id} onclick={e => open(e, item.id)}>
        <span class="list-row__ph">{#if item.cover}<WishPhoto image={item.cover} sizes="64px" placeholder={false} />{/if}</span>
        <span><span class="list-row__title">{item.title}</span>{#if item.note}<span class="list-row__note">{item.note}</span>{/if}</span>
        <span class="list-row__count">{countLabel(item.count)}</span>
      </a></li>
    {/each}
  </ul>
  {#if demos.some(item => item.id === 'example')}
    <a class="demo-entry" href="?list=example" onclick={e => open(e, 'example')}>
      <WishIcon name="eye" size={22} /><span><b>Посмотреть пример</b><br /><span class="meta">Наполненный вишлист — можно скопировать к себе</span></span>
    </a>
  {/if}
</div>
<WishBar label="Новый список" onClick={onCreate} plus />
