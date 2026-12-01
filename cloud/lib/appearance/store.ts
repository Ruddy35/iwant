import { db } from 'sdk';

const looks = ['editorial', 'gallery', 'compact'] as const;
const tones = ['rose', 'blue'] as const;

export type Look = typeof looks[number];
export type Tone = typeof tones[number];

export function isLook(value: unknown): value is Look {
  return looks.some(look => look === value);
}

export function isTone(value: unknown): value is Tone {
  return tones.some(tone => tone === value);
}

export async function loadAppearance(user: string) {
  const result = await db.get<{ look: string; tone: string; attempted_at: number }>(
    'SELECT look, tone, attempted_at FROM wishlist_appearance WHERE user_id = :user',
    { ':user': user },
  );
  return {
    look: isLook(result?.look) ? result.look : 'editorial' as const,
    tone: isTone(result?.tone) ? result.tone : null,
    tried: Boolean(result?.attempted_at),
  };
}

export async function loadJevKey() {
  const entry = await db.get<{ value: string }>("SELECT value FROM wishlist_settings WHERE name = 'jev_api_key'");
  return entry?.value?.trim() || '';
}

export async function saveManual(user: string, look: Look, tone: Tone) {
  await db.run(
    'INSERT INTO wishlist_appearance (user_id, look, tone) VALUES (:user, :look, :tone) '
      + 'ON CONFLICT(user_id) DO UPDATE SET look = excluded.look, tone = excluded.tone',
    { ':user': user, ':look': look, ':tone': tone },
  );
}

export async function claimSuggestion(user: string) {
  const result = await db.run(
    'INSERT INTO wishlist_appearance (user_id, attempted_at) VALUES (:user, :at) '
      + "ON CONFLICT(user_id) DO UPDATE SET attempted_at = excluded.attempted_at WHERE attempted_at = 0 AND tone = ''",
    { ':user': user, ':at': Date.now() },
  );
  return result.rowsAffected === 1;
}

export async function saveSuggestion(user: string, tone: Tone) {
  await db.run(
    "UPDATE wishlist_appearance SET tone = :tone WHERE user_id = :user AND tone = ''",
    { ':user': user, ':tone': tone },
  );
}
