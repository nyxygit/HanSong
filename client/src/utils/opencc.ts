import { Converter } from 'opencc-js';
import type { LyricLine } from '../api';

/**
 * Traditional -> Simplified Chinese conversion using opencc-js.
 * The converter is created lazily and reused across calls.
 */
let converter: ((text: string) => string) | null = null;

function getConverter(): (text: string) => string {
  if (!converter) {
    converter = Converter({ from: 'tw', to: 'cn' });
  }
  return converter;
}

/**
 * Convert a lyric line's text to Simplified Chinese.
 * Non-Chinese text passes through unchanged.
 */
export function toSimplified(text: string): string {
  try {
    return getConverter()(text);
  } catch {
    return text;
  }
}

/**
 * Map an array of lyric lines, converting each line's text to Simplified.
 */
export function convertToSimplified(lines: LyricLine[]): LyricLine[] {
  return lines.map((line) => ({ ...line, text: toSimplified(line.text) }));
}
