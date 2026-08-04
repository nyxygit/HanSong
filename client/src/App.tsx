import { useEffect } from 'react';
import { useAuthStore } from './store/authStore';
import { usePlayer } from './hooks/usePlayer';
import { LoginPage } from './components/LoginPage';
import { Player } from './components/Player';

export default function App() {
  const status = useAuthStore((s) => s.status);
  const init = useAuthStore((s) => s.init);
  const accessToken = useAuthStore((s) => s.accessToken);
  const profile = useAuthStore((s) => s.profile);
  const logout = useAuthStore((s) => s.logout);
  const { status: playerStatus, connect } = usePlayer();

  useEffect(() => {
    // If this is a fresh OAuth callback (spotifyId in the URL), the LoginPage
    // handles profile+token loading. Otherwise, restore the session from storage.
    const params = new URLSearchParams(window.location.search);
    const isCallback = params.get('login') === 'success' && params.get('spotifyId');
    if (!isCallback) {
      init();
    }
  }, [init]);

  // Once we have an access token, connect the Spotify player.
  useEffect(() => {
    if (accessToken) {
      connect();
    }
  }, [accessToken, connect]);

  if (status === 'loading') {
    return <div className="center-screen">Loading…</div>;
  }

  if (status !== 'authenticated' || !accessToken) {
    return <LoginPage />;
  }

  const displayName = profile?.display_name || profile?.email || profile?.spotify_id || 'User';

  return (
    <div className="app">
      <header className="app-header">
        <h1>HanSong</h1>
        <div className="header-right">
          <span className="player-ready">
            {playerStatus.isReady ? '● Player ready' : '○ Connecting to Spotify…'}
          </span>
          <div className="user-info">
            <span className="user-name" title={profile?.email ?? undefined}>
              {displayName}
            </span>
            <button className="logout-button" onClick={logout}>
              Log out
            </button>
          </div>
        </div>
      </header>
      <Player />
    </div>
  );
}
