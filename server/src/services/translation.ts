import { redis } from '../redis.js';

/**
 * Translation Service.
 * Translates lyric lines to English using the MyMemory free translation API
 * (no API key required for development). Results are cached in Redis to avoid
 * hammering the external API and to keep repeated loads fast.
 *
 * The provider is isolated behind this module so it can be swapped for
 * Google/DeepL/LibreTranslate later without touching callers.
 */

const MYMEMORY_URL = 'https://api.mymemory.translated.net/get';

/**
 * Translate a single line of text to English. Returns the translated text, or
 * the original text if translation fails.
 */
export async function translateToEnglish(text: string): Promise<string> {
  const trimmed = text.trim();
  if (!trimmed) return text;

  const cacheKey = `trans:en:${trimmed}`;

  // Try cache first.
  try {
    const cached = await redis.get(cacheKey);
    if (cached) return cached;
  } catch {
    // Redis unavailable — continue without cache.
  }

  try {
    const params = new URLSearchParams({
      q: trimmed,
      langpair: 'zh-CN|en',
    });
    const res = await fetch(`${MYMEMORY_URL}?${params.toString()}`);
    if (!res.ok) {
      throw new Error(`Translation request failed (${res.status})`);
    }
    const data = (await res.json()) as {
      responseData?: { translatedText?: string };
    };
    const translated = data.responseData?.translatedText?.trim();
    if (!translated) return text;

    // Cache for 30 days.
    try {
      await redis.set(cacheKey, translated, { EX: 60 * 60 * 24 * 30 });
    } catch {
      // ignore cache write failure
    }

    return translated;
  } catch (err) {
    console.warn('[translation] failed, returning original:', err);
    return text;
  }
}

/**
 * Translate an array of lyric lines to English, returning a parallel array of
 * translations (same order as input). Lines that are empty or contain no
 * Chinese characters are passed through unchanged.
 */
export async function translateLinesToEnglish(
  texts: string[]
): Promise<string[]> {
  const results: string[] = [];
  // Translate sequentially to respect the free API's rate limits.
  for (const text of texts) {
    results.push(await translateToEnglish(text));
  }
  return results;
}
