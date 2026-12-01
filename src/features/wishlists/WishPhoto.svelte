<script lang="ts">
  import './photo.css';
  import { isPrivatePhoto, loadPrivatePhoto } from '../../platform/private-photo.ts';
  import Icon from '../../shared/Icon.svelte';

  interface Props {
    image?: string;
    loading?: 'eager' | 'lazy';
    priority?: 'high' | 'auto';
    sizes?: string;
  }

  let {
    image, loading = 'lazy', priority = 'auto', sizes = '(max-width: 530px) 90vw, 480px',
  }: Props = $props();
  let failed = $state('');
  const sample = $derived(image?.match(/^\/demo\/(headphones|watch|backpack)\.webp$/)?.[1]);
  const srcset = $derived(sample ? `/demo/${sample}-480.webp 480w, ${image} 800w` : undefined);
</script>

<span class="photo-placeholder" aria-hidden="true"><Icon name="gift" size={26} /><small>{image ? 'Фото недоступно' : 'Без фото'}</small></span>
{#if image && image !== failed}
  {#key image}
    {#if isPrivatePhoto(image)}
      <img hidden use:loadPrivatePhoto={{ path: image, eager: loading === 'eager' }} alt="" decoding="async"
        onerror={() => failed = image || ''} />
    {:else}
      <img src={image} {srcset} sizes={srcset ? sizes : undefined} alt="" {loading} fetchpriority={priority}
      decoding="async" referrerpolicy="no-referrer" onerror={() => failed = image || ''} />
    {/if}
  {/key}
{/if}
