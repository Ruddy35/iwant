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
  note: 'Если сомневаешься — выбирай из свободных. Цвет кружки не важен.',
  source: '',
  demo: true,
  editable: false,
  wishes: [
    { id: 'bag', title: 'Кожаная сумка через плечо, коньячный цвет', note: 'Небольшая, чтобы помещались телефон и ключи.', price: '14 900 ₽', image: '/demo/bag.jpg', url: '' },
    { id: 'mug', title: 'Керамическая кружка ручной работы', note: '', price: '2 400 ₽', image: '/demo/mug.jpg', url: '' },
    { id: 'camera', title: 'Камера моментальной печати', note: 'И пара кассет к ней, если получится.', price: '13 500 ₽', image: '/demo/camera.jpg', url: '' },
    { id: 'book', title: '«Мастер и Маргарита», иллюстрированное издание', note: '', price: '', image: '', url: '' },
    { id: 'lamp', title: 'Лампа для чтения с поворотным плафоном', note: 'Серая или графитовая.', price: '7 800 ₽', image: '/demo/lamp.jpg', url: '' },
    { id: 'tote', title: 'Холщовая сумка-шопер', note: '', price: '1 900 ₽', image: '/demo/tote.jpg', url: '' },
    { id: 'oil', title: 'Масло для лица в стеклянном флаконе', note: '', price: '3 200 ₽', image: '/demo/oil.jpg', url: '' },
  ],
};

export const demos = [demo, example];

const demoPhotos = new Set([
  ...example.wishes.map(wish => wish.image).filter(Boolean),
  '/demo/headphones.webp', '/demo/watch.webp', '/demo/backpack.webp',
]);

export function isDemoPhoto(image: string) {
  return demoPhotos.has(image);
}
