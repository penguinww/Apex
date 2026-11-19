import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GAMEPLAY_MUSIC_DEFAULT_VOLUME,
  GAMEPLAY_MUSIC_URL,
  GAMEPLAY_MUSIC_VIDEO_ID,
  LOBBY_MUSIC_DEFAULT_VOLUME,
  LOBBY_MUSIC_URL,
  LOBBY_MUSIC_VIDEO_ID,
  buildYouTubePlayerVars,
  extractYouTubeVideoId,
  getActiveMusicMix,
  shouldPlayGameplayMusic,
  shouldPlayLobbyMusic,
} from './lobbyMusic';

test('extracts exact YouTube video IDs for both lobby and gameplay tracks', () => {
  assert.equal(extractYouTubeVideoId(LOBBY_MUSIC_URL), LOBBY_MUSIC_VIDEO_ID);
  assert.equal(LOBBY_MUSIC_VIDEO_ID, 'febrJNGqCY4');

  assert.equal(extractYouTubeVideoId(GAMEPLAY_MUSIC_URL), GAMEPLAY_MUSIC_VIDEO_ID);
  assert.equal(GAMEPLAY_MUSIC_VIDEO_ID, 'rAlD5TTrGDM');

  assert.equal(
    extractYouTubeVideoId('https://www.youtube.com/watch?v=rAlD5TTrGDM&t=12s'),
    'rAlD5TTrGDM'
  );
  assert.equal(extractYouTubeVideoId('not-a-url'), null);
});

test('lobby music plays only on title/lobby phase when unmuted', () => {
  assert.equal(shouldPlayLobbyMusic('title', false), true);
  assert.equal(shouldPlayLobbyMusic('title', true), false);
  assert.equal(shouldPlayLobbyMusic('countdown', false), false);
  assert.equal(shouldPlayLobbyMusic('racing', false), false);
  assert.equal(shouldPlayLobbyMusic('paused', false), false);
  assert.equal(shouldPlayLobbyMusic('finished', false), false);
});

test('gameplay music plays during countdown and racing at low volume compared to engine & lobby BGM', () => {
  assert.equal(shouldPlayGameplayMusic('title', false, false), false);
  assert.equal(shouldPlayGameplayMusic('countdown', false, false), true);
  assert.equal(shouldPlayGameplayMusic('racing', false, false), true);
  assert.equal(shouldPlayGameplayMusic('paused', false, false), false);
  assert.equal(shouldPlayGameplayMusic('finished', false, false), false);

  // Respects both BGM mute and in-race master audio mute
  assert.equal(shouldPlayGameplayMusic('racing', true, false), false);
  assert.equal(shouldPlayGameplayMusic('racing', false, true), false);

  // Gameplay music must stay low so the F1 engine sound remains clearly dominant
  assert.ok(GAMEPLAY_MUSIC_DEFAULT_VOLUME > 0 && GAMEPLAY_MUSIC_DEFAULT_VOLUME <= 22);
  assert.ok(GAMEPLAY_MUSIC_DEFAULT_VOLUME < LOBBY_MUSIC_DEFAULT_VOLUME);

  // Lobby and gameplay tracks are mutually exclusive across every phase
  for (const phase of ['title', 'countdown', 'racing', 'paused', 'finished']) {
    const mix = getActiveMusicMix(phase, false, false);
    assert.ok(!(mix.lobbyActive && mix.gameplayActive), `Both tracks active in ${phase}`);
  }
});

test('YouTube playerVars enable seamless looping, inline playback, and optional autoplay=0 preloading', () => {
  const lobbyVars = buildYouTubePlayerVars(LOBBY_MUSIC_VIDEO_ID, 'https://apex-gp.vercel.app', 1);
  assert.equal(lobbyVars.autoplay, 1);
  assert.equal(lobbyVars.loop, 1);
  assert.equal(lobbyVars.playlist, LOBBY_MUSIC_VIDEO_ID);
  assert.equal(lobbyVars.enablejsapi, 1);
  assert.equal(lobbyVars.playsinline, 1);
  assert.equal(lobbyVars.controls, 0);
  assert.equal(lobbyVars.origin, 'https://apex-gp.vercel.app');

  const gameplayVars = buildYouTubePlayerVars(
    GAMEPLAY_MUSIC_VIDEO_ID,
    'https://apex-gp.vercel.app',
    0
  );
  assert.equal(gameplayVars.autoplay, 0);
  assert.equal(gameplayVars.loop, 1);
  assert.equal(gameplayVars.playlist, GAMEPLAY_MUSIC_VIDEO_ID);
});
