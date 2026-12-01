<script lang="ts">
  import './photo.css';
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

<Icon name="gift" size={38} />
{#if image && image !== failed}
  {#key image}
    <img src={image} {srcset} sizes={srcset ? sizes : undefined} alt="" {loading} fetchpriority={priority}
      decoding="async" referrerpolicy="no-referrer" onerror={() => failed = image || ''} />
  {/key}
{/if}
