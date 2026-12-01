<script lang="ts">
  import Showcase from './concepts/Showcase.svelte';
  import type { WishlistViewProps } from './concepts/types.ts';

  let props: WishlistViewProps = $props();
  const visible = $derived(props.list.wishes.map((wish, index) => ({ wish, position: index + 1 })).filter(({ wish }) =>
    props.filter === 'all' || (props.filter === 'reserved' ? wish.reserved : !wish.reserved)));
  const firstMediaId = $derived(visible.find(({ wish }) => wish.image)?.wish.id);
</script>

<Showcase {...props} {visible} {firstMediaId} />
