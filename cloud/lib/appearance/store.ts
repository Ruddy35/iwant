import { db } from 'sdk';

const looks = ['editorial', 'gallery', 'compact'] as const;
const tones = ['rose', 'blue'] as const;
// v0.5.1 also wrote -1 when no request had reached JEV. Only resolve retries it.
const legacyUnconfirmedAttempt = -1;
const v052UncertainAttempt = -2;
// Outside the JavaScript timestamp range. Older servers leave positive outcomes alone.
const v053UncertainAttempt = Number.MAX_SAFE_INTEGER;
const binaryTieAttempt = Number.MAX_SAFE_INTEGER - 1;
const leaseMs = 60_000;

export type Look = typeof looks[number];
export type Tone = typeof tones[number];
export type SuggestionAction = 'resolve' | 'suggest';
export type Suggestion = Tone | 'uncertain' | 'unavailable';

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
    attemptedAt: result?.attempted_at ?? 0,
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

export function attemptStatus(attemptedAt: number, action: SuggestionAction = 'resolve') {
  if (attemptedAt === binaryTieAttempt) return 'uncertain';
  if (attemptedAt === v052UncertainAttempt || attemptedAt === v053UncertainAttempt) return action === 'suggest' ? 'uncertain' : null;
  if (attemptedAt === legacyUnconfirmedAttempt) return action === 'suggest' ? 'unavailable' : null;
  if (attemptedAt > 0) return 'unavailable';
  if (attemptedAt < 0 && -attemptedAt > Date.now() - leaseMs) return 'pending';
  return null;
}

export async function claimSuggestion(user: string, action: SuggestionAction) {
  const now = Date.now();
  const claim = -now;
  const result = await db.run(
    'INSERT INTO wishlist_appearance (user_id, attempted_at) VALUES (:user, :claim) '
      + 'ON CONFLICT(user_id) DO UPDATE SET attempted_at = excluded.attempted_at '
      + "WHERE tone = '' AND (attempted_at BETWEEN :retryFrom AND 0 OR attempted_at = :retryPositive "
      + "OR attempted_at < :previousUncertain AND attempted_at >= :expired)",
    {
      ':user': user, ':claim': claim, ':retryFrom': action === 'resolve' ? v052UncertainAttempt : 0,
      ':retryPositive': action === 'resolve' ? v053UncertainAttempt : null,
      ':previousUncertain': v052UncertainAttempt, ':expired': -(now - leaseMs),
    },
  );
  return result.rowsAffected === 1 ? claim : null;
}

export async function finishSuggestion(user: string, claim: number, result: Suggestion, action: SuggestionAction) {
  let finishedAt = Date.now();
  if (result === 'uncertain') finishedAt = binaryTieAttempt;
  if (result === 'unavailable') finishedAt = action === 'resolve' ? 0 : legacyUnconfirmedAttempt;
  await db.run(
    "UPDATE wishlist_appearance SET tone = :tone, attempted_at = :finished WHERE user_id = :user AND attempted_at = :claim AND tone = ''",
    { ':user': user, ':claim': claim, ':finished': finishedAt, ':tone': isTone(result) ? result : '' },
  );
}
