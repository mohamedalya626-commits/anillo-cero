// Ajustes del jugador: valores por defecto, validación de lo guardado y
// migración desde versiones anteriores. Lógica pura (sin DOM ni Three.js).
import { getDifficulty } from './difficulty.js';
import { migrateQuality, QUALITY_ORDER } from './quality.js';
import { normalizeSoundSettings, SOUND_LIMITS } from './sound-settings.js';
import { CAM } from './camera-math.js';

export const PLAYER_COUNTS = Object.freeze([2, 10, 25, 50, 75, 100]);
export const normalizePlayerCount = value => PLAYER_COUNTS.includes(Number(value)) ? Number(value) : 100;

export const VERSION = '0.7.0';
export const VERSION_LABEL = 'v0.7';
export const SETTINGS_KEY = 'anillo.ajustes';
export const RECORDS_KEY = 'anillo.marcas';

// Colores de la mira. La clave se guarda; el valor va a la variable CSS --cross.
export const CROSS_COLORS = Object.freeze({
  blanco: '#ffffff', cian: '#22e6ff', lima: '#7dff9a', magenta: '#ff5ce1', ambar: '#ffc247',
});
export const CROSS_LABELS = Object.freeze({ blanco: 'Blanco', cian: 'Cian', lima: 'Lima', magenta: 'Magenta', ambar: 'Ámbar' });

// Deslizadores de la ventana de ajustes (los de sonido salen de SOUND_CHANNELS).
//   tab: pestaña   key: campo de `settings`   unit: cómo se muestra el valor
export const SLIDERS = Object.freeze([
  { key: 'scale', tab: 'video', label: 'Escala de resolución', min: 50, max: 100, step: 5, def: 100, unit: '%', hint: 'Menos resolución, más fluidez.' },
  { key: 'fov', tab: 'video', label: 'Campo de visión', min: CAM.FOV_MIN, max: CAM.FOV_MAX, step: 1, def: CAM.FOV_BASE, unit: '°' },
  { key: 'sens', tab: 'controls', label: 'Sensibilidad del ratón', min: CAM.SENS_MIN, max: CAM.SENS_MAX, step: 0.05, def: 1, unit: 'x' },
  { key: 'adsSens', tab: 'controls', label: 'Sensibilidad apuntando', min: CAM.ADS_MIN, max: CAM.ADS_MAX, step: 0.05, def: 1, unit: 'x' },
  { key: 'hudScale', tab: 'game', label: 'Escala del HUD', min: 80, max: 130, step: 5, def: 100, unit: '%' },
].map((row) => Object.freeze(row)));

// Interruptores de la ventana de ajustes.
export const TOGGLES = Object.freeze({ music: true, flashes: true, screenFx: true, invertY: false, showFps: false });

export const SETTINGS_DEFAULTS = Object.freeze({
  music: true, quality: 'alta', flashes: true, screenFx: true, volume: 45, difficulty: 'normal', playerCount: 100,
  scale: 100, fov: CAM.FOV_BASE, sens: 1, adsSens: 1, invertY: false, hudScale: 100, cross: 'blanco', showFps: false,
});

const number = (value, row) => {
  const v = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof v !== 'number' || !Number.isFinite(v)) return row.def;
  const stepped = Math.round(v / row.step) * row.step;
  return Math.round(Math.max(row.min, Math.min(row.max, stepped)) * 1000) / 1000;
};

// Texto del valor de un deslizador: «85 %», «72°», «×1,25».
export function sliderLabel(row, value) {
  const v = number(value, row);
  if (row.unit === 'x') return `×${v.toFixed(2).replace('.', ',')}`;
  return row.unit === '°' ? `${v}°` : `${v} %`;
}

// Devuelve un objeto de ajustes completo y válido a partir de lo guardado, sea
// lo que sea (nulo, de otra versión, a medio escribir o manipulado a mano).
// Lo desconocido se descarta; el antiguo `fx: false` pasa a calidad «baja».
export function normalizeSettings(saved) {
  const input = saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
  const out = { ...SETTINGS_DEFAULTS };
  for (const key of Object.keys(TOGGLES)) {
    if (typeof input[key] === 'boolean') out[key] = input[key];
    else if (key === 'music' && key in input) out[key] = !!input[key]; // versiones viejas guardaban 0/1
  }
  out.playerCount = normalizePlayerCount(input.playerCount);
  out.quality = migrateQuality(input);
  out.difficulty = getDifficulty(typeof input.difficulty === 'string' ? input.difficulty : undefined).id;
  for (const row of SLIDERS) out[row.key] = number(input[row.key], row);
  out.cross = Object.hasOwn(CROSS_COLORS, input.cross) ? input.cross : SETTINGS_DEFAULTS.cross;
  const volume = Number(input.volume);
  // El volumen heredado puede pasar de 100: es refuerzo.
  out.volume = typeof input.volume !== 'boolean' && input.volume !== null && Number.isFinite(volume)
    ? Math.max(0, Math.min(SOUND_LIMITS.master * 100, volume)) : SETTINGS_DEFAULTS.volume;
  out.sound = normalizeSoundSettings(input.sound, { volume: out.volume });
  out.volume = Math.round(out.sound.master * 100);
  return out;
}

// ¿Es un nivel de calidad válido? (los botones de la ventana lo comprueban)
export const isQuality = (id) => QUALITY_ORDER.includes(id);

// Densidad de píxel final: el tope del nivel de calidad por la escala elegida.
export function pixelRatioFor(deviceRatio, qualityCap, scalePercent) {
  const device = Number.isFinite(deviceRatio) && deviceRatio > 0 ? deviceRatio : 1;
  const scale = Number.isFinite(scalePercent) ? Math.max(50, Math.min(100, scalePercent)) / 100 : 1;
  return Math.max(0.5, Math.min(device, qualityCap) * scale);
}

// --- Marcas personales (mejor puesto, más bajas, victorias) ---
export function normalizeRecords(saved) {
  const input = saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
  const whole = (v, min) => (Number.isInteger(v) && v >= min ? v : 0);
  return { matches: whole(input.matches, 0), wins: whole(input.wins, 0), bestRank: whole(input.bestRank, 1), mostKills: whole(input.mostKills, 0) };
}

// Suma una partida a las marcas. Devuelve las marcas nuevas y qué récord cayó
// (`fresh`: 'rank', 'kills', ambos o ninguno). La primera partida no presume de récord.
export function updateRecords(saved, result) {
  const before = normalizeRecords(saved), next = { ...before }, fresh = [];
  const rank = Number.isInteger(result?.rank) && result.rank >= 1 ? result.rank : 0;
  const kills = Number.isInteger(result?.kills) && result.kills >= 0 ? result.kills : 0;
  next.matches++;
  if (result?.win) next.wins++;
  if (rank && (!before.bestRank || rank < before.bestRank)) { next.bestRank = rank; if (before.matches > 0) fresh.push('rank'); }
  if (kills > before.mostKills) { next.mostKills = kills; if (before.matches > 0) fresh.push('kills'); }
  return { records: next, fresh };
}
