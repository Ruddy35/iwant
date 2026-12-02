export interface Wish {
  id: string;
  title: string;
  note: string;
  price: string;
  url: string;
  image: string;
  reserved?: 0 | 1 | boolean;
  mine?: 0 | 1 | boolean;
  date?: string;
}

export interface Wishlist {
  id: string;
  title: string;
  note: string;
  source: string;
  wishes: Wish[];
  editable: boolean;
  demo?: boolean;
  author?: string;
}

export interface ListSummary {
  id: string;
  title: string;
  note: string;
  count: number;
  cover?: string;
}

export interface HomeResponse {
  lists: ListSummary[];
  demo: Wishlist;
  demos: Wishlist[];
  botUsername: string;
  selected?: Wishlist;
}

export type ModalType = 'list' | 'order' | 'wish' | 'reserve' | 'details' | 'share' | 'deleteList' | 'deleteWish';
export type WishFilter = 'all' | 'free' | 'reserved';
export type EditorForm = Partial<Pick<Wish, 'title' | 'note' | 'price' | 'url' | 'image' | 'date'>>;

export type ActivityType = 'list_view' | 'wish_view' | 'outbound' | 'reserve' | 'cancel';

export interface ActivityActor {
  actorId: string;
  actor: string;
}

export interface ActivityEvent extends ActivityActor {
  id: number;
  at: number;
  type: ActivityType;
  wishId: string | null;
  wishTitle: string | null;
  date: string;
}

export interface HistoryResponse {
  events: ActivityEvent[];
  actors: ActivityActor[];
  nextBefore: number | null;
}

export interface LinkPreview {
  title: string;
  description: string;
  image: string;
}
