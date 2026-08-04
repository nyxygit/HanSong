import { usePlayer } from '../hooks/usePlayer';
import { Karaoke } from './Karaoke';

/**
 * Player UI for Week 2.
 * Provides full playback controls: play/pause, next/prev, seek, and volume.
 * Shows the current track's metadata (title, artist, album art) in a
 * "Now Playing" view. Position updates stream in real time from the SDK.
 */
export function Player() {
  const { status, togglePlay, seek, setVolume, next, previous } = usePlayer();

  const track = status.currentTrack;

  return (
    <div className="player">
      {status.error && <div className="player-error">⚠️ {status.error}</div>}

      {!track ? (
        <div className="no-track">
          <p>No track playing.</p>
          <p className="hint">
            Open Spotify and start playing a song, or use the HanSong player
            controls below once a track is loaded.
          </p>
        </div>
      ) : (
        <div className="now-playing">
          {track.imageUrl && (
            <img className="album-art" src={track.imageUrl} alt={track.albumName} />
          )}
          <div className="track-info">
            <div className="track-name">{track.name}</div>
            <div className="track-artist">{track.artists.join(', ')}</div>
            <div className="track-album">{track.albumName}</div>
          </div>
        </div>
      )}

      <div className="controls">
        <button
          className="control-button"
          onClick={previous}
          disabled={!status.isReady}
          aria-label="Previous track"
          title="Previous track"
        >
          ⏮
        </button>
        <button
          className="control-button play-button"
          onClick={togglePlay}
          disabled={!status.isReady}
          aria-label={status.isPlaying ? 'Pause' : 'Play'}
        >
          {status.isPlaying ? '⏸' : '▶'}
        </button>
        <button
          className="control-button"
          onClick={next}
          disabled={!status.isReady}
          aria-label="Next track"
          title="Next track"
        >
          ⏭
        </button>
        <button
          className="control-button"
          onClick={() => seek(Math.max(0, status.position - 10000))}
          disabled={!status.isReady}
        >
          ⏪ -10s
        </button>
        <button
          className="control-button"
          onClick={() => seek(Math.min(status.duration, status.position + 10000))}
          disabled={!status.isReady}
        >
          ⏩ +10s
        </button>
      </div>

      <div className="seek-row">
        <span className="time-label">{formatTime(status.position)}</span>
        <input
          type="range"
          className="seek-bar"
          min={0}
          max={status.duration || 1}
          value={status.position}
          onChange={(e) => seek(Number(e.target.value))}
          disabled={!status.isReady}
          aria-label="Seek"
        />
        <span className="time-label">{formatTime(status.duration)}</span>
      </div>

      <div className="volume-row">
        <span className="volume-icon">🔊</span>
        <input
          type="range"
          className="volume-bar"
          min={0}
          max={1}
          step={0.01}
          value={status.volume}
          onChange={(e) => setVolume(Number(e.target.value))}
          disabled={!status.isReady}
          aria-label="Volume"
        />
      </div>

      <Karaoke />
    </div>
  );
}

function formatTime(ms: number): string {
  const totalSec = Math.floor(ms / 1000);
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}
