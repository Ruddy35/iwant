import type { Wishlist } from '../../shared/types.ts';

export const demo: Wishlist = {
  id: 'demo',
  title: 'Моя обсессия',
  author: 'Лада Князева',
  note: '',
  source: 'https://ohmywishes.com/users/id343666199/lists/e305300c-530f-494d-b782-2516fec1ebc8',
  demo: true,
  editable: false,
  wishes: [],
};

export const example: Wishlist = {
  id: 'example',
  title: 'На день рождения',
  note: '',
  source: '',
  demo: true,
  editable: false,
  wishes: [
    { id: 'headphones', title: 'Наушники', note: 'Полноразмерные, с мягкими амбушюрами.', price: '8 900 ₽', image: '/demo/headphones.webp', url: '' },
    { id: 'watch', title: 'Наручные часы', note: 'Круглый корпус и светлый ремешок.', price: '6 500 ₽', image: '/demo/watch.webp', url: '' },
    { id: 'backpack', title: 'Городской рюкзак', note: 'С отделением для ноутбука.', price: '4 200 ₽', image: '/demo/backpack.webp', url: '' },
  ],
};

export const demos = [demo, example];
