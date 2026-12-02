import { readable } from 'svelte/store';
import type { Wish } from '../../shared/types.ts';

export const brut = readable(false, set => {
  const update = () => set(document.documentElement.dataset.design === 'brut');
  update();
  window.addEventListener('iwant:appearancechange', update);
  return () => window.removeEventListener('iwant:appearancechange', update);
});

export type GiftState = 'free' | 'reserved' | 'mine' | 'taken';
export interface ReservationIssue { wishId: string; message: string }

export function giftState(wish: Wish, editable: boolean): GiftState {
  if (!wish.reserved) return 'free';
  if (editable) return 'reserved';
  return wish.mine ? 'mine' : 'taken';
}

const dayMonth = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'long', timeZone: 'UTC' });

export function giftDate(date: string) {
  const formatted = dayMonth.format(new Date(date + 'T00:00:00Z'));
  const year = Number(date.slice(0, 4));
  return year === new Date().getFullYear() ? formatted : formatted + ' ' + year;
}
