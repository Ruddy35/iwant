import type { ModalType, Wish, WishFilter, Wishlist } from '../../../shared/types.ts';

import type { ReservationIssue } from '../wish-presentation.ts';

export interface WishlistViewProps {
  list: Wishlist;
  filter: WishFilter;
  action: string;
  onFilter: (filter: WishFilter) => void;
  onCopyDemo: () => void;
  onOpen: (type: ModalType, item?: Wishlist | Wish) => void;
  onOrderSaved?: (list: Wishlist) => void;
  notify?: (message: string) => void;
  onOrderModeChange?: (active: boolean) => void;
  onMenuChange?: (active: boolean) => void;
  reservationIssue?: ReservationIssue;
  onExample?: () => void;
  onHistory: () => void;
  onOutbound: (event: MouseEvent, wish: Wish) => void;
}
