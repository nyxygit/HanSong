import { pinyin } from 'pinyin-pro';

/**
 * A single annotated segment of a lyric line.
 * For Chinese characters, `char` is the character and `pinyin` is its reading.
 * For non-Chinese text (spaces, punctuation, English), `pinyin` is null.
 */
export interface PinyinSegment {
  char: string;
  pinyin: string | null;
}

/**
 * Convert a line of text into per-character segments with pinyin annotations.
 * Chinese characters get their pinyin; everything else passes through with
 * `pinyin: null`. This lets the UI render pinyin beneath each character.
 */
export function toPinyinSegments(text: string): PinyinSegment[] {
  const segments: PinyinSegment[] = [];
  const chars = Array.from(text);

  // Batch consecutive Chinese characters so pinyin-pro can disambiguate
  // multi-character words correctly.
  let chineseBuffer = '';

  const flush = () => {
    if (!chineseBuffer) return;
    const readings = pinyin(chineseBuffer, {
      type: 'array',
      toneType: 'symbol',
      v: true,
    });
    const charsInBuffer = Array.from(chineseBuffer);
    charsInBuffer.forEach((c, i) => {
      segments.push({ char: c, pinyin: readings[i] ?? null });
    });
    chineseBuffer = '';
  };

  for (const c of chars) {
    if (/[\u3400-\u9fff\uf900-\ufaff]/.test(c)) {
      chineseBuffer += c;
    } else {
      flush();
      segments.push({ char: c, pinyin: null });
    }
  }
  flush();

  return segments;
}
