// Central configuration for the signage player.
import { version } from '../package.json';

export const PLAYER_VERSION = version;
export const MOUNT_ID = 'player-root';

// API origin, resolved exactly like the admin console (src/lib/api.js there):
//   1. VITE_API_BASE (backend ORIGIN only, no trailing slash, no /api) wins.
//   2. Otherwise localhost → the local Laravel backend, anything else → production.
// A production build without env therefore calls the real API host, never the
// static host the player itself is served from.
const ENV_API_BASE = import.meta.env?.VITE_API_BASE;
const host = typeof window !== 'undefined' ? window.location.hostname : '';
const API_ORIGIN = ENV_API_BASE
  ? String(ENV_API_BASE).replace(/\/+$/, '')
  : (host === 'localhost' || host === '127.0.0.1' ? 'http://127.0.0.1:3004' : 'https://crisprtech.app');

export const API_BASE = `${API_ORIGIN}/api/system/signage/player`;

export const HEARTBEAT_MS = 60_000;
export const DEFAULT_REFRESH_SECONDS = 30;
export const REQUEST_TIMEOUT_MS = 15_000;
export const TRANSITION_MS = 800;
export const CURSOR_IDLE_MS = 3000;

// True only in the standalone build (player-app/vite.config.js defines it).
// In the monorepo the player shares an origin with the admin console.
export const STANDALONE = typeof __PLAYER_STANDALONE__ !== 'undefined' && __PLAYER_STANDALONE__ === true;

const params = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams();
export const QUERY = {
  // ?sw=1 turns the service worker on in dev; ?sw=0 turns it off in a build.
  sw: params.get('sw'),
  // ?rotate=270 flips the direction a portrait screen is rotated (default 90).
  rotate: params.get('rotate'),
  // ?fullscreen=0 stops the player asking for fullscreen on first interaction.
  fullscreen: params.get('fullscreen'),
};
