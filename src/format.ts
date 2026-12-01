const wishPlural = new Intl.PluralRules('ru');
const wishWords: Partial<Record<Intl.LDMLPluralRule, string>> = { one: 'желание', few: 'желания' };
const dateFormatter = new Intl.DateTimeFormat('ru', { dateStyle: 'long', timeZone: 'UTC' });
const timestampFormatter = new Intl.DateTimeFormat('ru', { dateStyle: 'medium', timeStyle: 'short' });

export function countLabel(count: number): string {
  return `${count} ${wishWords[wishPlural.select(count)] || 'желаний'}`;
}

export function formatDate(date: string): string {
  return dateFormatter.format(new Date(`${date}T00:00:00Z`));
}

export function formatTimestamp(timestamp: number): string {
  return timestampFormatter.format(timestamp);
}
