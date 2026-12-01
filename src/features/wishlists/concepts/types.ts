import type { ModalType, Wish, WishFilter, Wishlist } from '../../../shared/types.ts';

export interface WishlistViewProps {
  list: Wishlist;
  filter: WishFilter;
  action: string;
  onFilter: (filter: WishFilter) => void;
  onCopyDemo: () => void;
  onOpen: (type: ModalType, item?: Wishlist | Wish) => void;
  onExample?: () => void;
  onHistory: () => void;
  onOutbound: (event: MouseEvent, wish: Wish) => void;
}

export interface ConceptProps extends WishlistViewProps {
  visible: { wish: Wish; position: number }[];
  firstMediaId?: string;
}
