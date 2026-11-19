export const LOBBY_MUSIC_URL = 'https://youtu.be/febrJNGqCY4?si=mZvGaaafUr6904JV';
export const LOBBY_MUSIC_VIDEO_ID = 'febrJNGqCY4';
export const LOBBY_MUSIC_TITLE = '33 Max Verstappen (Instrumental Mix)';
export const LOBBY_MUSIC_STORAGE_KEY = 'apexgp_lobby_music_muted';
export const LOBBY_MUSIC_DEFAULT_VOLUME = 48;

export const GAMEPLAY_MUSIC_URL = 'https://youtu.be/rAlD5TTrGDM?si=8ywh7tocnJrK1Y8k';
export const GAMEPLAY_MUSIC_VIDEO_ID = 'rAlD5TTrGDM';
export const GAMEPLAY_MUSIC_TITLE = 'Hans Zimmer - F1';
// Intentionally kept low relative to the F1 engine & race SFX mix so the engine stays dominant
export const GAMEPLAY_MUSIC_DEFAULT_VOLUME = 18;

const YOUTUBE_ID_REGEX = /^[A-Za-z0-9_-]{11}$/;

export function extractYouTubeVideoId(urlOrId: string): string | null {
  const trimmed = urlOrId.trim();
  if (!trimmed) return null;
  if (YOUTUBE_ID_REGEX.test(trimmed)) return trimmed;

  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.replace(/^www\./, '');
    if (host === 'youtu.be') {
      const candidate = parsed.pathname.split('/').filter(Boolean)[0] ?? '';
      return YOUTUBE_ID_REGEX.test(candidate) ? candidate : null;
    }
    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com') {
      const vParam = parsed.searchParams.get('v');
      if (vParam && YOUTUBE_ID_REGEX.test(vParam)) return vParam;
      const parts = parsed.pathname.split('/').filter(Boolean);
      if ((parts[0] === 'embed' || parts[0] === 'shorts' || parts[0] === 'live') && parts[1]) {
        return YOUTUBE_ID_REGEX.test(parts[1]) ? parts[1] : null;
      }
    }
  } catch {
    return null;
  }

  return null;
}

export function shouldPlayLobbyMusic(phase: string, muted: boolean): boolean {
  return phase === 'title' && !muted;
}

export function shouldPlayGameplayMusic(
  phase: string,
  bgmMuted: boolean,
  masterAudioMuted = false
): boolean {
  return (phase === 'countdown' || phase === 'racing') && !bgmMuted && !masterAudioMuted;
}

export interface ActiveMusicMix {
  lobbyActive: boolean;
  gameplayActive: boolean;
  lobbyVolume: number;
  gameplayVolume: number;
}

export function getActiveMusicMix(
  phase: string,
  bgmMuted: boolean,
  masterAudioMuted = false
): ActiveMusicMix {
  return {
    lobbyActive: shouldPlayLobbyMusic(phase, bgmMuted),
    gameplayActive: shouldPlayGameplayMusic(phase, bgmMuted, masterAudioMuted),
    lobbyVolume: LOBBY_MUSIC_DEFAULT_VOLUME,
    gameplayVolume: GAMEPLAY_MUSIC_DEFAULT_VOLUME,
  };
}

export interface YouTubePlayerVars {
  autoplay: 0 | 1;
  controls: 0 | 1;
  disablekb: 0 | 1;
  enablejsapi: 1;
  fs: 0 | 1;
  iv_load_policy: 3;
  loop: 0 | 1;
  modestbranding: 1;
  playlist: string;
  playsinline: 1;
  rel: 0;
  origin?: string;
}

export function buildYouTubePlayerVars(
  videoId: string,
  origin?: string,
  autoplay: 0 | 1 = 1
): YouTubePlayerVars {
  const vars: YouTubePlayerVars = {
    autoplay,
    controls: 0,
    disablekb: 1,
    enablejsapi: 1,
    fs: 0,
    iv_load_policy: 3,
    loop: 1,
    modestbranding: 1,
    playlist: videoId,
    playsinline: 1,
    rel: 0,
  };
  if (origin && origin.startsWith('http')) {
    vars.origin = origin;
  }
  return vars;
}
