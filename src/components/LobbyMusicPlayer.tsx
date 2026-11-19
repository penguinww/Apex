import { useEffect, useRef, useState } from 'react';
import {
  LOBBY_MUSIC_DEFAULT_VOLUME,
  LOBBY_MUSIC_VIDEO_ID,
  buildYouTubePlayerVars,
  type YouTubePlayerVars,
} from '../game/lobbyMusic';

interface YTPlayerInstance {
  playVideo: () => void;
  pauseVideo: () => void;
  mute: () => void;
  unMute: () => void;
  setVolume: (volume: number) => void;
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void;
  getIframe?: () => HTMLIFrameElement | null;
  destroy: () => void;
}

interface YTPlayerEvent {
  target: YTPlayerInstance;
  data: number;
}

interface YTNamespace {
  Player: new (
    element: HTMLElement | string,
    options: {
      height: string | number;
      width: string | number;
      videoId: string;
      playerVars?: YouTubePlayerVars;
      events?: {
        onReady?: (event: YTPlayerEvent) => void;
        onStateChange?: (event: YTPlayerEvent) => void;
        onError?: (event: YTPlayerEvent) => void;
      };
    }
  ) => YTPlayerInstance;
  PlayerState?: {
    ENDED: number;
    PLAYING: number;
    PAUSED: number;
    BUFFERING: number;
    CUED: number;
  };
}

declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let ytApiPromise: Promise<YTNamespace> | null = null;

function loadYouTubeIframeApi(): Promise<YTNamespace> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Window unavailable'));
  }
  if (window.YT && typeof window.YT.Player === 'function') {
    return Promise.resolve(window.YT);
  }
  if (ytApiPromise) {
    return ytApiPromise;
  }

  ytApiPromise = new Promise<YTNamespace>((resolve, reject) => {
    const prevCallback = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      if (typeof prevCallback === 'function') {
        try {
          prevCallback();
        } catch {
          // ignore third-party callback error
        }
      }
      if (window.YT && typeof window.YT.Player === 'function') {
        resolve(window.YT);
      } else {
        reject(new Error('YouTube IFrame API failed to initialize'));
      }
    };

    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://www.youtube.com/iframe_api"]'
    );
    if (!existing) {
      const script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      script.onerror = () => {
        ytApiPromise = null;
        reject(new Error('Failed to load YouTube IFrame API'));
      };
      document.head.appendChild(script);
    }
  });

  return ytApiPromise;
}

interface LobbyMusicPlayerProps {
  active: boolean;
  muted: boolean;
  videoId?: string;
  volume?: number;
  title?: string;
  testId?: string;
  playTrigger?: number;
  onPlayingChange?: (playing: boolean) => void;
}

export function LobbyMusicPlayer({
  active,
  muted,
  videoId = LOBBY_MUSIC_VIDEO_ID,
  volume = LOBBY_MUSIC_DEFAULT_VOLUME,
  title = 'Background music',
  testId = 'lobby-music-host',
  playTrigger = 0,
  onPlayingChange,
}: LobbyMusicPlayerProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<YTPlayerInstance | null>(null);
  const readyRef = useRef(false);
  const activeRef = useRef(active);
  const mutedRef = useRef(muted);
  const volumeRef = useRef(volume);
  const onPlayingChangeRef = useRef(onPlayingChange);
  const [isPlaying, setIsPlaying] = useState(false);
  const [apiReady, setApiReady] = useState(false);

  activeRef.current = active;
  mutedRef.current = muted;
  volumeRef.current = Math.max(0, Math.min(100, Math.round(volume)));
  onPlayingChangeRef.current = onPlayingChange;

  const updatePlaying = (next: boolean) => {
    setIsPlaying(next);
    onPlayingChangeRef.current?.(next);
  };

  const syncPlayback = () => {
    const player = playerRef.current;
    if (!player || !readyRef.current) return;
    try {
      if (activeRef.current && !mutedRef.current) {
        player.unMute();
        player.setVolume(volumeRef.current);
        player.playVideo();
      } else {
        player.pauseVideo();
        updatePlaying(false);
      }
    } catch {
      // Ignore transient YouTube IFrame postMessage errors
    }
  };

  // Mount YouTube IFrame player once per videoId and keep alive across phases for instant switching
  useEffect(() => {
    let cancelled = false;
    const host = hostRef.current;
    if (!host) return;

    // Create a dedicated inner mount node so YouTube replacing it with <iframe> never breaks React
    host.innerHTML = '';
    const slot = document.createElement('div');
    host.appendChild(slot);

    loadYouTubeIframeApi()
      .then((YT) => {
        if (cancelled || !host.contains(slot)) return;
        const origin =
          typeof window !== 'undefined' && window.location.origin.startsWith('http')
            ? window.location.origin
            : undefined;
        const initialAutoplay: 0 | 1 = activeRef.current && !mutedRef.current ? 1 : 0;

        const player = new YT.Player(slot, {
          width: 240,
          height: 180,
          videoId,
          playerVars: buildYouTubePlayerVars(videoId, origin, initialAutoplay),
          events: {
            onReady: (event) => {
              if (cancelled) return;
              readyRef.current = true;
              setApiReady(true);
              try {
                event.target.setVolume(volumeRef.current);
                const iframe = event.target.getIframe?.();
                if (iframe) {
                  iframe.setAttribute('allow', 'autoplay; encrypted-media');
                  iframe.setAttribute('tabindex', '-1');
                  iframe.setAttribute('title', title);
                }
              } catch {
                // ignore
              }
              syncPlayback();
            },
            onStateChange: (event) => {
              if (cancelled) return;
              const playingState = YT.PlayerState?.PLAYING ?? 1;
              const endedState = YT.PlayerState?.ENDED ?? 0;
              const pausedState = YT.PlayerState?.PAUSED ?? 2;

              if (event.data === playingState) {
                if (!activeRef.current || mutedRef.current) {
                  try {
                    event.target.pauseVideo();
                  } catch {
                    // ignore
                  }
                  updatePlaying(false);
                } else {
                  try {
                    event.target.setVolume(volumeRef.current);
                  } catch {
                    // ignore
                  }
                  updatePlaying(true);
                }
              } else if (event.data === endedState) {
                if (activeRef.current && !mutedRef.current) {
                  try {
                    event.target.seekTo(0, true);
                    event.target.setVolume(volumeRef.current);
                    event.target.playVideo();
                  } catch {
                    // ignore
                  }
                } else {
                  updatePlaying(false);
                }
              } else if (event.data === pausedState) {
                updatePlaying(false);
              }
            },
            onError: () => {
              if (!cancelled) {
                updatePlaying(false);
              }
            },
          },
        });
        playerRef.current = player;
      })
      .catch(() => {
        // Offline or blocked YouTube script — fail gracefully without crashing the game
      });

    return () => {
      cancelled = true;
      readyRef.current = false;
      setApiReady(false);
      updatePlaying(false);
      if (playerRef.current) {
        try {
          playerRef.current.destroy();
        } catch {
          // ignore
        }
        playerRef.current = null;
      }
      host.innerHTML = '';
    };
  }, [videoId]);

  // Sync play/pause & volume whenever phase, mute state, volume, or manual trigger changes
  useEffect(() => {
    syncPlayback();
  }, [active, muted, volume, playTrigger, apiReady]);

  // Autoplay unlock: if browser blocked initial autoplay before user gesture, start on first tap/click/keypress
  useEffect(() => {
    if (!active || muted || isPlaying) return;

    const unlockAndPlay = () => {
      if (!activeRef.current || mutedRef.current) return;
      syncPlayback();
    };

    window.addEventListener('pointerdown', unlockAndPlay, true);
    window.addEventListener('keydown', unlockAndPlay, true);
    return () => {
      window.removeEventListener('pointerdown', unlockAndPlay, true);
      window.removeEventListener('keydown', unlockAndPlay, true);
    };
  }, [active, muted, isPlaying, apiReady]);

  return (
    <div
      ref={hostRef}
      aria-hidden="true"
      data-testid={testId}
      data-video-id={videoId}
      data-volume={volumeRef.current}
      data-active={active}
      data-muted={muted}
      data-playing={isPlaying}
      className="pointer-events-none fixed -left-[9999px] -top-[9999px] h-[180px] w-[240px] opacity-0"
    />
  );
}
