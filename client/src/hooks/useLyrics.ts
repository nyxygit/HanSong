import { useEffect, useMemo, useRef, useState } from 'react';
import { api, type LyricLine, type LyricsResult } from '../api';
import { useAuthStore } from '../store/authStore';
import { usePlayer } from './usePlayer';
import { convertToSimplified } from '../utils/opencc';
import { toPinyinSegments, type PinyinSegment } from '../utils/pinyin';

export interface AnnotatedLine extends LyricLine {
  /** Per-character pinyin segments for the line's text. */
  pinyin: PinyinSegment[];
}

export interface LyricsState {
  /** Normalized lyric lines (Traditional -> Simplified applied) + pinyin. */
  lines: AnnotatedLine[];
  /** true if lines carry timestamps (synced), false for plain-text fallback. */
  synced: boolean;
  loading: boolean;
  error: string | null;
  /** Index of the currently active line, or -1 when none. */
  activeIndex: number;
  /** Whether pinyin annotations are shown. */
  showPinyin: boolean;
  /** Whether English translations are shown. */
  showTranslation: boolean;
  /** Toggle pinyin annotations. */
  togglePinyin: () => void;
  /** Toggle English translations. */
  toggleTranslation: () => void;
  /** Seek the player to a given position (ms). */
  seek: (positionMs: number) => void;
}

/**
 * useLyrics
 * Fetches lyrics for the currently playing track and computes the active line
 * from the playback position. Re-fetches whenever the track changes.
 */
export function useLyrics(): LyricsState {
  const { status, seek } = usePlayer();
  const track = status.currentTrack;
  const position = status.position;
  const spotifyId = useAuthStore((s) => s.spotifyId);

  const [lines, setLines] = useState<AnnotatedLine[]>([]);
  const [synced, setSynced] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showPinyin, setShowPinyin] = useState(true);
  const [showTranslation, setShowTranslation] = useState(true);
  const trackIdRef = useRef<string | null>(null);

  // Fetch lyrics whenever the current track or auth identity changes.
  useEffect(() => {
    const trackId = track?.id ?? null;

    if (!trackId || !spotifyId) {
      setLines([]);
      setSynced(true);
      setError(null);
      trackIdRef.current = null;
      return;
    }

    // Avoid re-fetching the same track.
    if (trackIdRef.current === trackId) return;
    trackIdRef.current = trackId;

    let cancelled = false;
    setLoading(true);
    setError(null);

    api
      .getLyrics(trackId, spotifyId)
      .then((result: LyricsResult) => {
        if (cancelled) return;
        const simplified = convertToSimplified(result.lines);
        setLines(
          simplified.map((line) => ({
            ...line,
            pinyin: toPinyinSegments(line.text),
          }))
        );
        setSynced(result.synced);
      })
      .catch((err) => {
        if (cancelled) return;
        console.error('[useLyrics] failed to load lyrics:', err);
        setError('Could not load lyrics for this track.');
        setLines([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [track?.id, spotifyId]);

  // Compute the active line index from the current playback position.
  const activeIndex = useMemo(() => {
    if (!synced || lines.length === 0) return -1;
    let idx = -1;
    for (let i = 0; i < lines.length; i++) {
      const t = lines[i].time;
      if (t !== null && t <= position) {
        idx = i;
      } else {
        break;
      }
    }
    return idx;
  }, [lines, synced, position]);

  const togglePinyin = () => setShowPinyin((v) => !v);
  const toggleTranslation = () => setShowTranslation((v) => !v);

  return {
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
  };
}
