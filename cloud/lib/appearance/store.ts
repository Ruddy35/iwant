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
  const result = await db.get<{ look: string; tone: string }>(
    'SELECT look, tone FROM wishlist_appearance WHERE user_id = :user',
    { ':user': user },
  );
  return {
    look: isLook(result?.look) ? result.look : 'editorial' as const,
    tone: isTone(result?.tone) ? result.tone : null,
  };
}

export async function saveManual(user: string, look: Look, tone: Tone) {
  await db.run(
    'INSERT INTO wishlist_appearance (user_id, look, tone) VALUES (:user, :look, :tone) '
      + 'ON CONFLICT(user_id) DO UPDATE SET look = excluded.look, tone = excluded.tone',
    { ':user': user, ':look': look, ':tone': tone },
  );
}
