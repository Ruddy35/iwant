import type { Wishlist } from '../../shared/types.ts';

export const demo: Wishlist = {
  id: 'demo',
  title: 'Моя обсессия',
  author: 'Лада Князева',
  note: '',
  source: '',
  demo: true,
  editable: false,
  wishes: [],
};

export const example: Wishlist = {
  id: 'example',
  title: 'Новоселье',
  note: 'Пример вишлиста: посмотри, как это выглядит, и скопируй к себе.',
  source: '',
  demo: true,
  editable: false,
  wishes: [
    { id: 'lamp', title: 'Лампа для чтения с поворотным плафоном', note: '', price: '7 800 ₽', image: '/demo/lamp.jpg', url: '' },
    { id: 'mug', title: 'Набор керамических кружек, две штуки', note: 'Можно разные по цвету.', price: '4 600 ₽', image: '/demo/mug.jpg', url: '' },
    { id: 'tote', title: 'Холщовая сумка-шопер', note: '', price: '1 900 ₽', image: '/demo/tote.jpg', url: '', reserved: true },
    { id: 'camera', title: 'Камера моментальной печати', note: '', price: '13 500 ₽', image: '/demo/camera.jpg', url: '' },
    { id: 'oil', title: 'Масло для лица в стеклянном флаконе', note: '', price: '3 200 ₽', image: '/demo/oil.jpg', url: '' },
  ],
};

export const demos = [demo, example];

const demoPhotos = new Set([
  ...example.wishes.map(wish => wish.image).filter(Boolean),
  '/demo/bag.jpg', '/demo/headphones.webp', '/demo/watch.webp', '/demo/backpack.webp',
]);

export function isDemoPhoto(image: string) {
  return demoPhotos.has(image);
}
