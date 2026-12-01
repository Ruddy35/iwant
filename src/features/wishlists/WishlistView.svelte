<script lang="ts">
  import { onMount } from 'svelte';
  import { appearanceEvent, readAppearance } from '../appearance/preferences.ts';
  import type { Look } from '../appearance/preferences.ts';
  import './concepts/shared.css';
  import Lookbook from './concepts/Lookbook.svelte';
  import type { WishlistViewProps } from './concepts/types.ts';

  let props: WishlistViewProps = $props();
  let look = $state<Look>(readAppearance().appearance.look);
  let Showcase = $state<typeof import('./concepts/Showcase.svelte').default>();
  let Planner = $state<typeof import('./concepts/Planner.svelte').default>();
  let failure = $state('');
  const visible = $derived(props.filter === 'all' ? props.list.wishes : props.list.wishes.filter(wish =>
    props.filter === 'reserved' ? wish.reserved : !wish.reserved));
  const firstMediaId = $derived(visible.find(wish => wish.image)?.id);

  async function loadLook(current: Look) {
    failure = '';
    try {
      if (current === 'gallery' && !Showcase) Showcase = (await import('./concepts/Showcase.svelte')).default;
      else if (current === 'compact' && !Planner) Planner = (await import('./concepts/Planner.svelte')).default;
    } catch {
      if (current === look) failure = 'Не удалось загрузить макет.';
    }
  }

  onMount(() => {
    const update = () => {
      const value = document.documentElement.dataset.look;
      look = value === 'gallery' || value === 'compact' ? value : 'editorial';
      void loadLook(look);
    };
    update();
    window.addEventListener(appearanceEvent, update);
    return () => window.removeEventListener(appearanceEvent, update);
  });
</script>

{#if look === 'gallery' && Showcase}
  <Showcase {...props} {visible} {firstMediaId} />
{:else if look === 'compact' && Planner}
  <Planner {...props} {visible} {firstMediaId} />
{:else if look === 'editorial'}
  <Lookbook {...props} {visible} {firstMediaId} />
{:else if failure}
  <div class="empty"><p role="alert">{failure}</p>
    <button class="button outline" onclick={() => loadLook(look)}>Попробовать снова</button></div>
{:else}
  <div class="loading" role="status"><span></span> Загружаем оформление</div>
{/if}
