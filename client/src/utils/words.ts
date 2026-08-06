import { Segment, useDefault } from 'segmentit';
import { pinyin } from 'pinyin-pro';

/**
 * A segmented word from a lyric line.
 * `word` is the Chinese word (or non-Chinese token), `pinyin` is its reading
 * (null for non-Chinese tokens), and `meaning` is the English translation
 * (filled in later by the backend).
 */
export interface WordSegment {
  word: string;
  pinyin: string | null;
  meaning: string | null;
}

let segment: Segment | null = null;

function getSegment(): Segment {
  if (!segment) {
    segment = new Segment();
    useDefault(segment);
  }
  return segment;
}

/**
 * Segment a Chinese lyric line into words, each annotated with pinyin.
 * Non-Chinese tokens (spaces, punctuation, English) are preserved as-is with
 * `pinyin: null`. Meanings are left null and filled in via the backend.
 */
export function segmentLine(text: string): WordSegment[] {
  const tokens = getSegment().doSegment(text, { simple: true }) as string[];
  return tokens.map((token) => {
    const hasChinese = /[\u3400-\u9fff\uf900-\ufaff]/.test(token);
    if (!hasChinese) {
      return { word: token, pinyin: null, meaning: null };
    }
    const reading = pinyin(token, { toneType: 'symbol', v: true });
    return { word: token, pinyin: reading, meaning: null };
  });
}
