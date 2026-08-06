import { useEffect, useRef, useState } from 'react';
import { useLyrics } from '../hooks/useLyrics';
import { LineDetails } from './LineDetails';

/**
 * Karaoke view.
 * Renders synced lyrics with optional pinyin under each character and an
 * English translation stacked below each line. Highlights the active line,
 * auto-scrolls so it stays centered, and lets the user click a line to seek.
 * Each line has a small button that opens a detailed word-by-word breakdown.
 */
export function Karaoke() {
  const {
    lines,
    synced,
    loading,
    error,
    activeIndex,
    showPinyin,
    showTranslation,
    togglePinyin,
    toggleTranslation,
    seek,
  } = useLyrics();
  const containerRef = useRef<HTMLDivElement>(null);
  const activeRef = useRef<HTMLDivElement>(null);
  const [detailsIndex, setDetailsIndex] = useState<number | null>(null);

  // Keep the active line vertically centered in the scroll container.
  useEffect(() => {
    const container = containerRef.current;
    const active = activeRef.current;
    if (!container || !active || activeIndex < 0) return;

    const containerHeight = container.clientHeight;
    const activeTop = active.offsetTop;
    const activeHeight = active.clientHeight;
    const target = activeTop - containerHeight / 2 + activeHeight / 2;

    container.scrollTop = target;
  }, [activeIndex]);

  if (loading) {
    return <div className="karaoke karaoke-empty">Loading lyrics…</div>;
  }

  if (error) {
    return <div className="karaoke karaoke-empty">{error}</div>;
  }

  if (lines.length === 0) {
    return (
      <div className="karaoke karaoke-empty">
        No lyrics found for this track.
      </div>
    );
  }

  const handleLineClick = (time: number | null) => {
    if (time !== null) {
      seek(time);
    }
  };

  return (
    <div className="karaoke">
      <div className="karaoke-toolbar">
        <button
          className={`toggle-button${showPinyin ? ' active' : ''}`}
          onClick={togglePinyin}
        >
          拼 Pinyin
        </button>
        <button
          className={`toggle-button${showTranslation ? ' active' : ''}`}
          onClick={toggleTranslation}
        >
          EN Translation
        </button>
      </div>

      {!synced && (
        <div className="karaoke-notice">No synced lyrics — showing plain text.</div>
      )}

      <div className="karaoke-scroll" ref={containerRef}>
        {lines.map((line, i) => (
          <div
            key={i}
            ref={i === activeIndex ? activeRef : undefined}
            className={`karaoke-row${i === activeIndex ? ' active' : ''}`}
            onClick={() => handleLineClick(line.time)}
            title={line.time !== null ? 'Click to seek to this line' : undefined}
          >
            <button
              className="details-button"
              onClick={(e) => {
                e.stopPropagation();
                setDetailsIndex(i === detailsIndex ? null : i);
              }}
              aria-label="Show word breakdown"
              title="Word breakdown"
            >
              ⓘ
            </button>

            <div className="karaoke-line">
              {showPinyin ? (
                <span className="pinyin-text">
                  {line.pinyin.map((seg, j) =>
                    seg.pinyin ? (
                      <span className="pinyin-char" key={j}>
                        <span className="pinyin-tone">{seg.pinyin}</span>
                        <span className="pinyin-hanzi">{seg.char}</span>
                      </span>
                    ) : (
                      <span key={j}>{seg.char}</span>
                    )
                  )}
                </span>
              ) : (
                line.text || '\u00A0'
              )}
            </div>
            {showTranslation && (
              <div className="karaoke-translation">
                {line.translation || '\u00A0'}
              </div>
            )}

            {detailsIndex === i && (
              <LineDetails
                text={line.text}
                translation={line.translation}
                onClose={() => setDetailsIndex(null)}
              />
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
