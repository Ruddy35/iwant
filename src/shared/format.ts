const wishPlural = new Intl.PluralRules('ru');
const wishWords: Partial<Record<Intl.LDMLPluralRule, string>> = { one: 'желание', few: 'желания' };
const dateFormatter = new Intl.DateTimeFormat('ru', { dateStyle: 'long', timeZone: 'UTC' });
const timeFormatter = new Intl.DateTimeFormat('ru', { timeStyle: 'short' });

export function countLabel(count: number): string {
  return `${count} ${wishWords[wishPlural.select(count)] || 'желаний'}`;
}

export function formatDate(date: string): string {
  return dateFormatter.format(new Date(`${date}T00:00:00Z`));
}

export function formatTime(timestamp: number): string {
  return timeFormatter.format(timestamp);
}

export function localDate(date = new Date()): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}
