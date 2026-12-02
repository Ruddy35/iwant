<script lang="ts">
  import './photo.css';
  import { isPrivatePhoto, loadPrivatePhoto } from '../../platform/private-photo.ts';
  import Icon from '../../shared/Icon.svelte';

  interface Props {
    image?: string;
    loading?: 'eager' | 'lazy';
    priority?: 'high' | 'auto';
    sizes?: string;
    placeholder?: boolean;
    onLoad?: (source: string) => void;
  }

  let {
    image, placeholder = true, onLoad, loading = 'lazy', priority = 'auto', sizes = '(max-width: 530px) 90vw, 480px',
  }: Props = $props();
  let failed = $state('');
  const sample = $derived(image?.match(/^\/demo\/(headphones|watch|backpack)\.webp$/)?.[1]);
  const srcset = $derived(sample ? `/demo/${sample}-480.webp 480w, ${image} 800w` : undefined);

  function loaded(event: Event) {
    const source = event.currentTarget instanceof HTMLImageElement ? event.currentTarget.dataset.source : undefined;
    if (source) onLoad?.(source);
  }

  function broken(event: Event) {
    if (event.currentTarget instanceof HTMLImageElement) failed = event.currentTarget.dataset.source || '';
  }
</script>

{#if placeholder}<span class="photo-placeholder" aria-hidden="true"><Icon name="gift" size={26} /><small>{image ? 'Фото недоступно' : 'Без фото'}</small></span>{/if}
{#if image && image !== failed}
  {#key image}
    {#if isPrivatePhoto(image)}
      <img hidden use:loadPrivatePhoto={{ path: image, eager: loading === 'eager' }} data-source={image}
        alt="" draggable="false" onload={loaded} decoding="async" onerror={broken} />
    {:else}
      <img src={image} data-source={image} {srcset} sizes={srcset ? sizes : undefined} alt="" draggable="false"
        onload={loaded} {loading} fetchpriority={priority} decoding="async" referrerpolicy="no-referrer" onerror={broken} />
    {/if}
  {/key}
{/if}
