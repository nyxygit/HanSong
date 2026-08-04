import { useEffect, useState } from 'react';
import { api } from '../api';
import { useAuthStore } from '../store/authStore';

/**
 * Login page.
 * After the Spotify OAuth callback redirects back with ?login=success&spotifyId=...,
 * we resolve the user's profile via the spotifyId in the URL (robust against
 * cookie/proxy issues) and flip the auth store to authenticated.
 */
export function LoginPage() {
  const [error, setError] = useState<string | null>(null);
  const loadProfile = useAuthStore((s) => s.loadProfile);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const err = params.get('error');
    const login = params.get('login');
    const spotifyId = params.get('spotifyId');

    if (err) {
      setError(decodeURIComponent(err));
    } else if (login === 'success' && spotifyId) {
      loadProfile(spotifyId);
    }

    // Clear the query string so a refresh doesn't re-trigger the callback.
    window.history.replaceState({}, '', window.location.pathname);
  }, [loadProfile]);

  const handleLogin = () => {
    api.login();
  };

  return (
    <div className="login-page">
      <div className="login-card">
        <h1>🎤 HanSong</h1>
        <p>Learn Chinese by singing along to your favorite Spotify songs.</p>
        <button className="login-button" onClick={handleLogin}>
          Log in with Spotify
        </button>
        {error && <p className="error-text">Error: {error}</p>}
        <p className="hint">
          Requires a Spotify Premium account for in-app playback.
        </p>
      </div>
    </div>
  );
}
