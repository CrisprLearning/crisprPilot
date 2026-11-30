// Transition ids the player can animate; anything else falls back to a fade.
export const TRANSITIONS = ['fade', 'slide', 'zoom', 'blur', 'wipe', 'cinematic'];
export function safeTransition(t) {
  return TRANSITIONS.includes(t) ? t : 'fade';
}
