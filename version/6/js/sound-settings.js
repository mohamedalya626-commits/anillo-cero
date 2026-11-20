// Mezcla guardable: valores de 0 a 1. El ambiente queda deliberadamente suave.
export const SOUND_DEFAULTS = Object.freeze({
  master: 0.45, music: 0.8, effects: 1, ambience: 0.18, weather: 0.45, ui: 0.7,
});

export const SOUND_CHANNELS = Object.freeze([
  { id: 'master', label: 'Volumen general' },
  { id: 'music', label: 'Música' },
  { id: 'effects', label: 'Disparos y efectos' },
  { id: 'ambience', label: 'Ambiente y máquinas' },
  { id: 'weather', label: 'Lluvia, viento y truenos' },
  { id: 'ui', label: 'Interfaz' },
].map(Object.freeze));

export function normalizeSoundSettings(value, legacy = {}) {
  const input = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const previous = legacy && typeof legacy === 'object' ? legacy : {};
  const result = { ...SOUND_DEFAULTS };
  if (Number.isFinite(previous.volume)) result.master = Math.max(0, Math.min(1, previous.volume / 100));
  if (previous.music === false) result.music = 0;
  for (const key of Object.keys(result)) {
    if (Number.isFinite(input[key])) result[key] = Math.max(0, Math.min(1, input[key]));
  }
  return result;
}
