import { useEffect, useRef } from 'react';
import { useLyrics } from '../hooks/useLyrics';

/**
 * Karaoke view.
 * Renders synced lyrics with a side-by-side English translation panel,
 * highlights the active line, auto-scrolls so the active line stays centered,
 * and lets the user click a line to seek to it. Falls back to a plain-text
 * list when no synced lyrics are available.
 */
export function Karaoke() {
  const { lines, synced, loading, error, activeIndex, seek } = useLyrics();
  const containerRef = useRef<HTMLDivElement>(null);
  const activeRef = useRef<HTMLDivElement>(null);

  // Keep the active line vertically centered in the scroll container.
  useEffect(() => {
    const container = containerRef.current;
    const active = activeRef.current;
    if (!container || !active || activeIndex < 0) return;

    const containerHeight = container.clientHeight;
    const activeTop = active.offsetTop;
    const activeHeight = active.clientHeight;
    const target = activeTop - containerHeight / 2 + activeHeight / 2;

    // Use instant scroll for reliable centering; the container's CSS
    // scroll-behavior handles any smoothing.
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
            <div className="karaoke-line">{line.text || '\u00A0'}</div>
            <div className="karaoke-translation">
              {line.translation || '\u00A0'}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
