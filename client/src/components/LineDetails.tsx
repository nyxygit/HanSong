import { useEffect, useState } from 'react';
import { api } from '../api';
import { segmentLine, type WordSegment } from '../utils/words';

interface LineDetailsProps {
  text: string;
  translation?: string | null;
  onClose: () => void;
}

/**
 * LineDetails
 * Shows a detailed breakdown of a single lyric line: the sentence segmented
 * into individual words, each with pinyin and an English meaning, plus the
 * full sentence translation.
 */
export function LineDetails({ text, translation, onClose }: LineDetailsProps) {
  const [words, setWords] = useState<WordSegment[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    const segments = segmentLine(text);

    // Only translate Chinese words.
    const chineseWords = segments
      .filter((s) => s.pinyin !== null)
      .map((s) => s.word);

    if (chineseWords.length === 0) {
      setWords(segments);
      setLoading(false);
      return;
    }

    api
      .translateWords(chineseWords)
      .then(({ translations }) => {
        if (cancelled) return;
        let idx = 0;
        const annotated = segments.map((s) => {
          if (s.pinyin !== null) {
            return { ...s, meaning: translations[idx++] ?? null };
          }
          return s;
        });
        setWords(annotated);
      })
      .catch((err) => {
        console.error('[LineDetails] failed to translate words:', err);
        if (!cancelled) setWords(segments);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [text]);

  return (
    <div className="line-details" onClick={(e) => e.stopPropagation()}>
      <div className="line-details-header">
        <span className="line-details-title">Word breakdown</span>
        <button className="line-details-close" onClick={onClose} aria-label="Close">
          ✕
        </button>
      </div>

      <div className="line-details-sentence">{text}</div>

      {loading ? (
        <div className="line-details-loading">Loading word meanings…</div>
      ) : (
        <div className="line-details-words">
          {words.map((w, i) => (
            <div className="word-chip" key={i}>
              <span className="word-hanzi">{w.word}</span>
              {w.pinyin && <span className="word-pinyin">{w.pinyin}</span>}
              {w.meaning && <span className="word-meaning">{w.meaning}</span>}
            </div>
          ))}
        </div>
      )}

      {translation && (
        <div className="line-details-translation">
          <span className="line-details-label">Sentence:</span> {translation}
        </div>
      )}
    </div>
  );
}
