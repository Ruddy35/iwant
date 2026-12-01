type Fail = (status: number, message: string) => never;

function isWishIds(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(id => typeof id === 'string' && /^[a-z0-9-]{1,36}$/.test(id)) &&
    new Set(value).size === value.length;
}

export function readWishOrder(input: Record<string, unknown>, fail: Fail) {
  const { wishIds, ifMatch } = input;
  if (Object.keys(input).length !== 2 || !isWishIds(wishIds) || !isWishIds(ifMatch)) {
    return fail(400, 'Передай исходный и новый порядок желаний без повторов.');
  }
  const originalIds = new Set(ifMatch);
  if (ifMatch.length !== wishIds.length || wishIds.some(id => !originalIds.has(id))) {
    return fail(409, 'Состав списка изменился. Открой список заново.');
  }
  return { wishIds, ifMatch };
}

export function needsReorder(current: string[], order: ReturnType<typeof readWishOrder>, fail: Fail) {
  const matches = (ids: string[]) => current.length === ids.length && current.every((id, index) => id === ids[index]);
  if (matches(order.wishIds)) return false;
  if (!matches(order.ifMatch)) return fail(409, 'Порядок или состав списка изменился. Открой список заново.');
  return true;
}
