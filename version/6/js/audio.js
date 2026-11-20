// Sonido. El fusil y el subfusil se sintetizan con WebAudio; todo lo demás son
// muestras generadas con Higgsfield (assets/audio), recortadas y niveladas al
// cargar. Los sonidos del mundo se atenúan, se apagan y se retrasan con la
// distancia, y se reparten entre los dos oídos según de dónde vienen.
import { SOUND_DEFAULTS, normalizeSoundSettings } from './sound-settings.js';

// Volumen relativo de cada muestra una vez normalizada.
const GAIN = {
  step: 0.42, jump: 0.4, land: 0.6, land_heavy: 0.7, slide: 0.5, mantle: 0.55,
  reload_out: 0.6, reload_in: 0.65, shell_insert: 0.55, bolt_action: 0.6, dry_fire: 0.5, weapon_switch: 0.45,
  shot_shotgun: 0.85, shot_sniper: 0.9, overheat: 0.55, thruster: 0.55,
  hit_body: 0.55, hit_head: 0.65, kill: 0.75, hurt_1: 0.7, hurt_2: 0.7,
  shield_break: 0.7, shield_hit: 0.5, shield_down: 0.65,
  low_health: 0.4, impact_dirt: 0.5, impact_metal: 0.45, impact_energy: 0.5, whiz: 0.55,
  build_place: 0.5, build_break: 0.6, pickup_ammo: 0.55, pickup_shield: 0.5, pickup_heal: 0.5, pickup_mats: 0.5,
  pod_open: 0.65, item_drop: 0.5, use_shield: 0.5, use_repair: 0.5,
  zone_alarm: 0.5, zone_burn: 0.45, thunder_1: 0.5, thunder_2: 0.45,
  win: 0.8, lose: 0.8, ui_click: 0.4, ui_deny: 0.4, match_start: 0.7,
  drone_shot: 0.55, dog_bark: 0.6, dog_bite: 0.65, dog_run: 0.4, npc_destroy: 0.7,
};
// Los ambientes grabados no se reproducen: se evita cualquier canto incrustado
// y el fondo tonal que tapaba la música. Costa y clima usan ruido filtrado suave.
// Bucles de efecto (no dependen de la zona): fundido del empalme y volumen máximo.
const FX_LOOPS = { drone_hum: { fade: 0.6, level: 0.22 }, wind_fall: { fade: 1, level: 0.38 } };
const WEATHER = {
  rain: { frequency: 1800, type: 'lowpass', level: 0.11 },
  snow: { frequency: 280, type: 'lowpass', level: 0.035 },
  wind: { frequency: 430, type: 'lowpass', level: 0.055 },
};
// Música: volumen de cada pista. En partida va baja para que los disparos se lean.
const MUSIC = { menu: 0.5, game: 0.2, final: 0.24 };
const PICKUP = { ammo: 'pickup_ammo', shield: 'pickup_shield', med: 'pickup_heal', mats: 'pickup_mats' };
// Grabaciones con varios golpes seguidos: se separan y se alternan, como los pasos.
const isSet = (name) => name.startsWith('step_') || name === 'dog_run';
const MAX_VOICES = 30; // sonidos del mundo a la vez (los del propio jugador no cuentan)
const TAIL = 1;        // s: una muestra más larga se recuerda para poder cortarla al cambiar de partida

// Recorte de cada muestra. `onset`: fracción del pico a partir de la cual empieza
// (alta = arranca justo en el golpe; baja = conserva la entrada gradual).
// `max`: duración máxima en segundos. `last`: quedarse solo con el final.
// Las muestras largas llevan `max` para que no se solapen consigo mismas.
const SWELL = { onset: 0.03 };
const TRIM = {
  jump: { max: 0.35 }, land: { max: 0.45 }, land_heavy: { max: 0.9 }, slide: SWELL, mantle: { max: 0.6 }, dry_fire: { max: 0.25 }, shell_insert: { max: 0.3 },
  reload_out: { max: 0.6 }, reload_in: { onset: 0.1, max: 0.8 }, bolt_action: { max: 0.5 }, weapon_switch: { max: 0.5 },
  shot_shotgun: { onset: 0.1, max: 1.3 }, shot_sniper: { onset: 0.06, max: 1.6 },
  overheat: { onset: 0.05, max: 1.8 }, thruster: { onset: 0.03, max: 2.2 },
  hit_body: { max: 0.4 }, hit_head: { max: 0.5 }, hurt_1: { max: 0.5 }, hurt_2: { max: 0.5 },
  impact_dirt: { max: 0.45 }, impact_metal: { max: 0.5 }, impact_energy: { max: 0.55 }, whiz: { onset: 0.05, max: 0.6 },
  build_place: { onset: 0.03, last: 0.4 }, build_break: { max: 1.3 }, kill: { onset: 0.03, max: 1.8 },
  shield_break: { onset: 0.08, max: 1.4 }, shield_hit: { onset: 0.1, max: 0.4 }, shield_down: { onset: 0.06, max: 1.3 },
  pickup_ammo: { max: 0.6 }, pickup_shield: { onset: 0.05, max: 0.8 }, pickup_heal: { onset: 0.05, max: 0.9 }, pickup_mats: { max: 0.8 },
  pod_open: { onset: 0.1, max: 2.2 }, item_drop: { max: 0.5 }, use_shield: { onset: 0.03, max: 3 }, use_repair: { onset: 0.05, max: 3 },
  zone_alarm: { onset: 0.03, max: 4 }, zone_burn: { onset: 0.03, max: 0.85 },
  thunder_1: { onset: 0.05, max: 3.5 }, thunder_2: { onset: 0.03, max: 3.5 }, low_health: { onset: 0.05, max: 2.4 },
  win: { onset: 0.03, max: 7 }, lose: { onset: 0.03, max: 7 }, match_start: { onset: 0.03, max: 4 }, ui_click: { max: 0.2 }, ui_deny: { onset: 0.05, max: 0.3 },
  drone_shot: { onset: 0.1, max: 0.5 }, dog_bark: { onset: 0.08, max: 0.7 }, dog_bite: { onset: 0.08, max: 0.6 }, npc_destroy: { onset: 0.06, max: 1.4 },
};

// Número finito dentro de [lo, hi]; un NaN o un infinito se sustituyen por
// `fallback`. Ningún valor llega a un AudioParam sin pasar por aquí: un solo
// valor no finito lanza una excepción o deja muda la cadena entera.
export function safe(v, lo, hi, fallback = lo) {
  return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback;
}

// Recorte suave de seguridad: lineal hasta 0,7 y, a partir de ahí, se curva
// para no pasar nunca de 1 por fuerte que llegue la señal.
export function softClip(u) {
  const a = Math.abs(u);
  if (!(a > 0.7)) return Number.isFinite(u) ? u : 0;
  return Math.sign(u) * (0.7 + 0.3 * Math.tanh((a - 0.7) / 0.3));
}

// Detalle con el que suena un disparo ajeno según su distancia y su volumen ya
// atenuado: 0 no suena (no se crea ningún nodo), 1 solo un estampido lejano
// barato, 2 completo con balance y filtro.
export function shotLod(dist, vol) {
  if (!(dist <= 160) || !(vol >= 0.02)) return 0;
  return dist > 60 ? 1 : 2;
}

// Pista de música que toca en la partida: la intensa cuando la tormenta llega
// a su tercera fase (índice 2) o quedan 8 jugadores o menos.
export function matchTrack(phase, alive) {
  return phase >= 2 || alive <= 8 ? 'final' : 'game';
}

// Pico absoluto por muestra entre todos los canales.
function envelope(buffer) {
  const env = new Float32Array(buffer.length);
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const d = buffer.getChannelData(c);
    for (let i = 0; i < d.length; i++) { const v = Math.abs(d[i]); if (v > env[i]) env[i] = v; }
  }
  return env;
}

// Copia [start, end) a un búfer nuevo, nivelado y con fundidos cortos.
function cut(ctx, buffer, start, end, fadeIn, fadeOut, level = 0.9) {
  const rate = buffer.sampleRate, n = Math.max(1, end - start);
  const out = ctx.createBuffer(buffer.numberOfChannels, n, rate);
  let peak = 0;
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const d = buffer.getChannelData(c);
    for (let i = start; i < end; i++) { const v = Math.abs(d[i]); if (v > peak) peak = v; }
  }
  // Algunas muestras llegan grabadas muy bajas: se suben hasta 60 veces.
  const gain = peak > 0.001 ? Math.min(60, level / peak) : 1;
  const fi = Math.min(n, Math.floor(fadeIn * rate)), fo = Math.min(n, Math.floor(fadeOut * rate));
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const src = buffer.getChannelData(c), dst = out.getChannelData(c);
    for (let i = 0; i < n; i++) {
      let g = gain;
      if (i < fi) g *= i / fi;
      if (i >= n - fo) g *= (n - i) / fo;
      dst[i] = src[start + i] * g;
    }
  }
  return out;
}

// Quita el silencio inicial (para que el sonido responda al instante) y la cola.
export function trimmed(ctx, buffer, { onset = 0.2, max = 0, last = 0 } = {}) {
  const env = envelope(buffer), rate = buffer.sampleRate;
  let peak = 0;
  for (let i = 0; i < env.length; i++) if (env[i] > peak) peak = env[i];
  if (peak < 0.001) return buffer;
  let start = 0, end = env.length - 1;
  while (start < env.length && env[start] < peak * onset) start++;
  while (end > start && env[end] < peak * 0.02) end--;
  start = Math.max(0, start - Math.floor(0.006 * rate));
  end = Math.min(env.length, end + Math.floor(0.05 * rate));
  if (last) start = Math.max(start, end - Math.floor(last * rate));
  if (max) end = Math.min(end, start + Math.floor(max * rate));
  // Cuanto más largo el recorte, más largo el fundido final.
  return cut(ctx, buffer, start, end, 0.002, max || last ? Math.max(0.08, Math.min(0.5, max * 0.12)) : 0.03);
}

// Alternativa cuando los pasos no están bien separados: una ventana corta
// alrededor de cada máximo de energía, nivelada por separado.
function windows(ctx, buffer, count = 4) {
  const env = envelope(buffer), rate = buffer.sampleRate, hop = Math.floor(0.02 * rate);
  const frames = [];
  for (let i = 0; i + hop <= env.length; i += hop) {
    let e = 0;
    for (let j = i; j < i + hop; j++) e += env[j] * env[j];
    frames.push(e);
  }
  const out = [], taken = [];
  for (let n = 0; n < count; n++) {
    let best = -1;
    for (let f = 0; f < frames.length; f++) {
      if (taken.some((t) => Math.abs(t - f) < 15)) continue; // 0,3 s de separación
      if (best < 0 || frames[f] > frames[best]) best = f;
    }
    if (best < 0 || frames[best] <= 0) break;
    taken.push(best);
    const a = Math.max(0, (best - 2) * hop), b = Math.min(env.length, a + Math.floor(0.3 * rate));
    out.push(cut(ctx, buffer, a, b, 0.004, 0.06, 0.8));
  }
  return out;
}

// Separa una grabación de varios pasos en golpes individuales.
export function slices(ctx, buffer) {
  const env = envelope(buffer), rate = buffer.sampleRate;
  const win = Math.floor(0.008 * rate), smooth = new Float32Array(env.length);
  let peak = 0;
  for (let i = 0, run = 0; i < env.length; i++) { // media móvil de 8 ms
    run += env[i] - (i >= win ? env[i - win] : 0);
    smooth[i] = run / win;
    if (smooth[i] > peak) peak = smooth[i];
  }
  if (peak < 0.0005) return [];
  const on = peak * 0.3, off = peak * 0.08, gap = Math.floor(0.07 * rate);
  const out = [];
  let start = -1, quiet = 0;
  for (let i = 0; i <= smooth.length; i++) {
    const v = i < smooth.length ? smooth[i] : 0;
    if (start < 0) { if (v > on) { start = i; quiet = 0; } continue; }
    quiet = v < off ? quiet + 1 : 0;
    if (quiet >= gap || i === smooth.length) {
      const a = Math.max(0, start - Math.floor(0.012 * rate));
      const b = Math.min(env.length, Math.min(i - quiet + Math.floor(0.06 * rate), a + Math.floor(0.45 * rate)));
      if (b - a > 0.04 * rate) out.push(cut(ctx, buffer, a, b, 0.003, 0.04, 0.8));
      start = -1;
    }
  }
  return out;
}

// Funde el final con el principio para que el bucle no tenga salto.
// `level`: volumen medio al que se nivela (null deja el volumen original).
export function loopable(ctx, buffer, fade = 1.2, level = 0.11) {
  const rate = buffer.sampleRate, f = Math.min(Math.floor(fade * rate), Math.floor(buffer.length / 3));
  const n = buffer.length - f, out = ctx.createBuffer(buffer.numberOfChannels, n, rate);
  if (level === null) {
    // Sin nivelar (la música, minutos de audio): copia en bloque y solo se
    // recorre el tramo del empalme, para no parar el juego al decodificar.
    for (let c = 0; c < buffer.numberOfChannels; c++) {
      const src = buffer.getChannelData(c), dst = out.getChannelData(c);
      dst.set(src.subarray(0, n));
      for (let i = 0; i < f; i++) { const t = i / f; dst[i] = src[i] * Math.sqrt(t) + src[n + i] * Math.sqrt(1 - t); }
    }
    return out;
  }
  const bins = new Uint32Array(256);
  let energy = 0;
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const src = buffer.getChannelData(c), dst = out.getChannelData(c);
    for (let i = 0; i < n; i++) {
      let v = src[i];
      if (i < f) { const t = i / f; v = v * Math.sqrt(t) + src[n + i] * Math.sqrt(1 - t); }
      dst[i] = v;
      energy += v * v;
      bins[Math.min(255, Math.floor(Math.abs(v) * 255))]++;
    }
  }
  // Se nivela por volumen medio, no por pico: un chasquido aislado en la
  // grabación dejaría el resto inaudible. El percentil 99,99 marca el techo
  // real del sonido, de modo que los cantos fuertes no se recortan; solo los
  // chasquidos sueltos que quedan por encima se limitan.
  const total = n * out.numberOfChannels, rms = Math.sqrt(energy / total);
  let seen = 0, top = 1;
  for (let b = 255; b >= 0; b--) { seen += bins[b]; if (seen > total * 0.0001) { top = (b + 1) / 255; break; } }
  const gain = rms > 0.0002 ? Math.min(80, level / rms, 0.9 / top) : 1, limit = 0.9;
  for (let c = 0; c < out.numberOfChannels; c++) {
    const d = out.getChannelData(c);
    for (let i = 0; i < n; i++) d[i] = Math.max(-limit, Math.min(limit, d[i] * gain));
  }
  return out;
}


// Ganancia tras el compresor: compensa la que este añade por su cuenta y deja
// margen; el volumen del menú se aplica aquí, después de comprimir, para que
// el umbral no se mueva con el deslizador.
const POST = 1.4;

export class Sfx {
  constructor() {
    this.ctx = null;
    this.raw = {};       // nombre → ArrayBuffer (mp3) aún sin decodificar
    this.buf = {};       // nombre → AudioBuffer
    this.sets = {};      // nombre → variantes (pasos)
    this.loops = {};     // ambiente en reproducción
    this.fxLoops = {};   // bucles de efecto en reproducción (dron, viento de caída)
    this.weatherLoops = {}; // tres capas de ruido filtrado; ninguna contiene fauna ni música
    this.last = {};      // última vez que sonó cada cosa (para no saturar)
    this.lastPick = {};
    this.decoding = null;
    this.ambientTarget = null;
    this.ear = { x: 0, y: 0, z: 0, yaw: 0 };
    this.heard = { dist: 0, vol: 0, pan: 0, lowpass: 0, delay: 0 }; // resultado reutilizado de `from()`
    this.mix = normalizeSoundSettings();
    this.volume = this.mix.master;
    this.gameOn = true;  // ¿suena el mundo? (no en pausa ni en el menú)
    this.voices = 0;     // sonidos del mundo sonando ahora
    this.tails = new Map(); // muestras largas sonando: fuente → su ganancia
    this.fullAt = -1;
    this.tracks = {};    // música: nombre → { url, level, gain, node, buffer, loading, stopT }
    this.musicWanted = null;
    this.musicNow = undefined;
    this.preloads = new Set();
    this.preloading = Promise.resolve();
  }

  setSources(raw) { this.raw = raw || {}; }

  // Cadena de salida:
  //   efectos, ambiente y clima → sus buses → gameBus ┐
  //   interfaz (uiBus) y música (musicBus) ───┴→ master → compresor → volumen → recorte suave → altavoces
  // `gameBus` se cierra en pausa y en el menú; la interfaz y la música no pasan por él.
  init() {
    let fresh = false;
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.volume = safe(this.volume, 0, 1, 0.45); // un ajuste guardado corrupto no puede romper la cadena
      this.mix = normalizeSoundSettings({ ...this.mix, master: this.volume });
      const ctx = this.ctx = new AC();
      fresh = true;
      const bus = (level, dest) => { const g = ctx.createGain(); g.gain.value = level; g.connect(dest); return g; };
      this.master = ctx.createGain();
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -8; comp.knee.value = 6; comp.ratio.value = 12;
      comp.attack.value = 0.003; comp.release.value = 0.15;
      this.post = ctx.createGain();
      this.post.gain.value = POST * this.volume;
      // El recortador solo ve entradas de -1 a 1: se le da la señal a la mitad
      // y la curva cubre de -2 a 2, así protege también de lo que pase de escala.
      const guard = ctx.createWaveShaper(), curve = new Float32Array(1025);
      for (let i = 0; i < curve.length; i++) curve[i] = softClip((i / 512 - 1) * 2);
      guard.curve = curve;
      this.master.connect(comp).connect(this.post).connect(bus(0.5, guard));
      guard.connect(ctx.destination);

      this.gameBus = bus(this.gameOn ? 1 : 0, this.master);
      this.effectsBus = bus(this.mix.effects, this.gameBus);
      this.samples = bus(0.9, this.effectsBus);
      this.shots = bus(0.5, this.effectsBus);
      this.ambientBus = bus(0.8 * this.mix.ambience, this.gameBus);
      this.weatherBus = bus(0.7 * this.mix.weather, this.gameBus);
      this.uiBus = bus(0.9 * this.mix.ui, this.master);
      this.musicLevelBus = bus(this.mix.music, this.master);
      this.musicBus = bus(1, this.musicLevelBus); // el ducking no puede cambiar el volumen elegido
      // Disparos lejanos: un único filtro compartido en vez de uno por disparo.
      this.farShots = ctx.createBiquadFilter();
      this.farShots.type = 'lowpass';
      this.farShots.frequency.value = 1100;
      this.farShots.connect(this.shots);

      const len = ctx.sampleRate;
      this.noiseBuf = ctx.createBuffer(1, len, len);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      ctx.onstatechange = () => { if (ctx.state === 'running') this.last = {}; };
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    if (!this.decoding && Object.keys(this.raw).length) this.decoding = this.decodeAll();
    if (fresh) {
      if (this.musicWanted) { this.musicNow = undefined; this.music(this.musicWanted); }
      this.runPreloads();
    }
  }

  // Lleva un parámetro a `value` con suavidad, anulando lo que tuviera programado.
  ramp(param, value, seconds) {
    const now = this.ctx.currentTime;
    if (param.cancelAndHoldAtTime) param.cancelAndHoldAtTime(now); else param.cancelScheduledValues(now);
    param.setTargetAtTime(safe(value, 0, 4, 0), now, seconds);
  }

  setVolume(v) {
    this.setMix({ master: safe(v, 0, 1, SOUND_DEFAULTS.master) });
  }

  // Los controles actúan también sobre las fuentes que ya están sonando.
  // Un valor corrupto conserva el ajuste anterior; cero siempre significa silencio.
  setMix(values) {
    const next = { ...this.mix };
    for (const key of Object.keys(SOUND_DEFAULTS)) {
      if (Number.isFinite(values?.[key])) next[key] = values[key];
    }
    this.mix = normalizeSoundSettings(next);
    this.volume = this.mix.master;
    if (!this.ctx) return;
    for (const [param, value] of [
      [this.post.gain, POST * this.mix.master],
      [this.effectsBus.gain, this.mix.effects],
      [this.ambientBus.gain, 0.8 * this.mix.ambience],
      [this.weatherBus.gain, 0.7 * this.mix.weather],
      [this.uiBus.gain, 0.9 * this.mix.ui],
      [this.musicLevelBus.gain, this.mix.music],
    ]) this.ramp(param, value, 0.05);
  }

  // Abre o cierra todo el sonido del mundo (pausa y menú). Las colas largas
  // (truenos, alarma) callan con él; la interfaz y la música siguen sonando.
  gameAudio(on) {
    this.gameOn = !!on;
    if (!this.ctx) return;
    this.ramp(this.gameBus.gain, on ? 1 : 0, on ? 0.15 : 0.06);
    if (on) for (const name in this.fxLoops) this.fxLoops[name].touched = this.ctx.currentTime;
  }

  async decodeAll() {
    for (const [name, data] of Object.entries(this.raw)) {
      if (name.startsWith('amb_')) continue;
      try {
        const audio = await this.ctx.decodeAudioData(data.slice(0));
        if (isSet(name)) {
          const parts = slices(this.ctx, audio);
          this.sets[name] = parts.length >= 3 ? parts : windows(this.ctx, audio);
        } else if (FX_LOOPS[name]) this.buf[name] = loopable(this.ctx, audio, FX_LOOPS[name].fade);
        else this.buf[name] = trimmed(this.ctx, audio, TRIM[name]);
      } catch (error) {
        console.warn(`No se pudo decodificar el sonido ${name}:`, error);
      }
    }
  }

  // ¿Ha pasado `seconds` desde la última vez? Evita ráfagas del mismo sonido.
  due(key, seconds) {
    const now = this.ctx ? this.ctx.currentTime : 0;
    if (now - (this.last[key] ?? -99) < seconds) return false;
    this.last[key] = now;
    return true;
  }

  // ¿Cabe otro sonido del mundo? Con muchos tiroteos a la vez los que sobran no
  // se crean. Si el contador se quedara atascado, se rearma a los pocos segundos.
  room() {
    if (this.voices < MAX_VOICES) { this.fullAt = -1; return true; }
    const now = this.ctx.currentTime;
    if (this.fullAt < 0) this.fullAt = now;
    else if (now - this.fullAt > 4) { this.voices = 0; this.fullAt = -1; return true; }
    return false;
  }

  // Cuenta una fuente como sonido del mundo hasta que termina.
  hold(src) {
    if (!src) return;
    this.voices++;
    src.onended = () => { this.voices = Math.max(0, this.voices - 1); };
  }

  // Corta las muestras largas que sigan sonando (fanfarria de derrota, alarma,
  // truenos…): al empezar otra partida o volver al menú no se arrastran colas
  // de la anterior. Los clics de la interfaz no pasan por aquí.
  stopOneShots() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    for (const [src, gain] of this.tails) {
      gain.gain.setTargetAtTime(0, now, 0.02); // fundido corto: sin chasquido
      src.stop(now + 0.12);                    // al parar avisa (`onended`) y deja de contar como voz
    }
    this.tails.clear();
  }

  // --- Posición: quién escucha y cómo llega un sonido desde un punto ---------
  listener(x, y, z, yaw) {
    const e = this.ear;
    if (Number.isFinite(x + y + z + yaw)) { e.x = x; e.y = y; e.z = z; e.yaw = yaw; }
    // Un bucle de efecto que nadie renueva (su dueño murió o se acabó la partida) se apaga solo.
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    for (const name in this.fxLoops) {
      const loop = this.fxLoops[name];
      if (loop.level > 0 && now - loop.touched > 0.6) { loop.level = 0; this.ramp(loop.gain.gain, 0, 0.2); }
    }
  }

  // Volumen, balance, filtro y retardo de un sonido emitido en (x, y, z).
  // A `range` metros llega a la mitad; más lejos cae deprisa y pierde agudos.
  // Devuelve siempre el mismo objeto: hay que usarlo antes de volver a llamar.
  from(x, y, z, range = 14) {
    const e = this.ear, h = this.heard, dx = x - e.x, dy = y - e.y, dz = z - e.z, d = Math.hypot(dx, dy, dz);
    if (!Number.isFinite(d) || !(range > 0)) { h.dist = Infinity; h.vol = 0; h.pan = 0; h.lowpass = 300; h.delay = 0; return h; }
    h.dist = d;
    h.vol = 1 / (1 + Math.pow(d / range, 1.7));
    h.pan = d > 0.5 ? Math.max(-1, Math.min(1, (dx * Math.cos(e.yaw) - dz * Math.sin(e.yaw)) / d)) * 0.85 : 0;
    h.lowpass = 19000 / (1 + d / 26);
    h.delay = Math.min(0.9, d / 340);
    return h;
  }

  // Cadena de salida opcional: filtro de distancia y balance. Devuelve el nodo de entrada.
  route(dest, pan, lowpass) {
    let node = dest;
    pan = safe(pan, -1, 1, 0);
    if (pan && this.ctx.createStereoPanner) {
      const p = this.ctx.createStereoPanner();
      p.pan.value = pan;
      p.connect(node);
      node = p;
    }
    if (lowpass && lowpass < 17000) {
      const f = this.ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = safe(lowpass, 300, 17000, 300);
      f.connect(node);
      node = f;
    }
    return node;
  }

  // `bus`: por dónde sale (por defecto, las muestras del mundo). `world`: cuenta
  // para el tope de sonidos simultáneos; los del propio jugador nunca se descartan.
  play(name, vol = 1, { rate = 1, jitter = 0.05, delay = 0, gain = GAIN[name] ?? 1, pan = 0, lowpass = 0, bus = this.samples, world = false } = {}) {
    return this.emit(name, vol, rate, jitter, delay, gain, pan, lowpass, bus, world);
  }

  // Lo mismo con argumentos sueltos, para los sonidos del mundo: sin objetos intermedios.
  emit(name, vol, rate, jitter, delay, gain, pan, lowpass, bus, world) {
    if (!this.ctx || !(vol > 0.004)) return false;
    let buffer = this.buf[name];
    const set = this.sets[name];
    if (set) { // variante distinta de la anterior
      let i = Math.floor(Math.random() * set.length);
      if (set.length > 1 && i === this.lastPick[name]) i = (i + 1) % set.length;
      this.lastPick[name] = i;
      buffer = set[i];
    }
    if (!buffer || (world && !this.room())) return false;
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = safe(rate * (1 + (Math.random() * 2 - 1) * jitter), 0.25, 4, 1);
    const g = this.ctx.createGain();
    g.gain.value = safe(vol * gain, 0, 3, 0);
    src.connect(g).connect(this.route(bus || this.samples, pan, lowpass));
    if (world) this.hold(src);
    if (buffer.duration > TAIL && bus !== this.uiBus) {
      const ended = src.onended;
      this.tails.set(src, g);
      src.onended = () => { this.tails.delete(src); if (ended) ended(); };
    }
    src.start(this.ctx.currentTime + safe(delay, 0, 2, 0));
    return true;
  }

  // Muestra emitida desde un punto del mundo. Lo que no se va a oír se descarta
  // antes de crear nada. `opts.every`: segundos mínimos entre dos iguales
  // (`opts.key` agrupa varias muestras bajo el mismo límite).
  at(name, x, y, z, vol = 1, range = 14, opts = {}) {
    if (!this.ctx) return false;
    const f = this.from(x, y, z, range);
    vol *= f.vol;
    if (!(vol >= 0.012)) return false;
    if (opts.every && !this.due(opts.key || name, opts.every)) return false;
    return this.emit(name, vol, opts.rate ?? 1, opts.jitter ?? 0.05, (opts.delay || 0) + f.delay, opts.gain ?? GAIN[name] ?? 1, f.pan, f.lowpass, opts.bus || this.samples, true);
  }

  // --- Síntesis (fusil, subfusil y capa grave de las armas pesadas) -----------
  // Salen por el bus de disparos. Devuelven la fuente creada (o null).
  noise(dur, freq, q, gain, type = 'lowpass', sweep = 0, out = this.shots, delay = 0) {
    gain = safe(gain, 0, 2, 0);
    if (!this.ctx || gain <= 0.002) return null;
    dur = safe(dur, 0.01, 2, 0.1);
    const t = this.ctx.currentTime + safe(delay, 0, 2, 0);
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = this.ctx.createBiquadFilter();
    f.type = type; f.frequency.setValueAtTime(safe(freq, 40, 18000, 1000), t); f.Q.value = safe(q, 0.0001, 30, 1);
    if (sweep) f.frequency.exponentialRampToValueAtTime(safe(sweep, 40, 18000, 40), t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f).connect(g).connect(out || this.shots);
    src.start(t, Math.random() * 0.5, dur + 0.02);
    return src;
  }

  tone(f0, f1, dur, gain, type = 'sine', delay = 0, out = this.shots) {
    gain = safe(gain, 0, 2, 0);
    if (!this.ctx || gain <= 0.002) return null;
    dur = safe(dur, 0.01, 2, 0.1);
    const t = this.ctx.currentTime + safe(delay, 0, 2, 0);
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(safe(f0, 20, 18000, 200), t);
    o.frequency.exponentialRampToValueAtTime(safe(f1, 20, 18000, 20), t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(out || this.shots);
    o.start(t); o.stop(t + dur + 0.02);
    return o;
  }

  // Disparo. `where` ({x, y, z}) lo sitúa en el mundo; sin él es el del propio
  // jugador: suena en la mano, nunca se descarta y aparta un poco la música.
  // Los ajenos se criban antes de crear ningún nodo: fuera de alcance no suenan,
  // los lejanos son un estampido barato y hay un mínimo de tiempo entre dos.
  shot(kind, vol = 1, where = null) {
    if (!this.ctx) return;
    vol = safe(vol, 0, 1.5, 0);
    const heavy = kind === 'shotgun' || kind === 'sniper';
    let pan = 0, lowpass = 0, delay = 0;
    if (where) {
      const f = this.from(where.x, where.y, where.z, 34);
      vol *= f.vol;
      const lod = shotLod(f.dist, vol);
      if (!lod || !this.due((lod === 1 ? 'far_' : 'near_') + kind, lod === 1 ? 0.07 : 0.03) || !this.room()) return;
      delay = f.delay;
      if (lod === 1) {
        this.hold(this.noise(heavy ? 0.3 : 0.16, heavy ? 700 : 1000, 0.6, (heavy ? 1.3 : 0.9) * vol, 'lowpass', 180, this.farShots, delay));
        return;
      }
      pan = f.pan; lowpass = f.lowpass;
    } else this.duck(heavy ? 1 : 0.6);
    const out = this.route(this.shots, pan, lowpass), world = !!where;
    let voice;
    if (kind === 'shotgun') {
      // Detonación grabada con un golpe grave sintetizado debajo; sin la muestra, solo síntesis.
      const sample = this.play('shot_shotgun', vol, { jitter: 0.05, pan, lowpass, delay, world });
      this.tone(118, 36, 0.3, (sample ? 0.4 : 0.7) * vol, 'sine', delay, out);
      voice = this.noise(sample ? 0.06 : 0.32, sample ? 5200 : 1400, 0.6, (sample ? 0.25 : 0.9) * vol, sample ? 'highpass' : 'lowpass', sample ? 0 : 200, out, delay);
    } else if (kind === 'sniper') {
      const sample = this.play('shot_sniper', vol, { jitter: 0.03, pan, lowpass, delay, world });
      this.tone(170, 44, 0.26, (sample ? 0.35 : 0.6) * vol, 'triangle', delay, out);
      voice = this.noise(sample ? 0.05 : 0.4, sample ? 6500 : 2000, 0.7, (sample ? 0.28 : 0.9) * vol, sample ? 'highpass' : 'lowpass', sample ? 0 : 260, out, delay);
    } else if (kind === 'smg') {
      voice = this.noise(0.09, 3200, 0.8, 0.5 * vol, 'lowpass', 700, out, delay);
      this.tone(320, 120, 0.06, 0.3 * vol, 'square', delay, out);
    } else {
      voice = this.noise(0.14, 2400, 0.7, 0.65 * vol, 'lowpass', 400, out, delay);
      this.tone(210, 70, 0.1, 0.45 * vol, 'triangle', delay, out);
    }
    if (world) this.hold(voice);
  }

  // --- Muestras del propio jugador --------------------------------------------
  step(surface = 'concrete', vol = 1) { this.play(`step_${surface}`, vol, { jitter: 0.1, gain: GAIN.step }); }
  jump() { this.play('jump'); }
  land(vol = 1) { this.play('land', vol); }
  landHeavy(vol = 1) { this.play('land_heavy', vol, { jitter: 0.03 }); } // aterrizaje tras la caída inicial
  thruster(vol = 1) { if (this.due('thruster', 0.25)) this.play('thruster', vol, { jitter: 0.04 }); }
  overheat() { if (this.due('overheat', 0.6)) this.play('overheat', 1, { jitter: 0.03 }); } // sin aliento
  slide() { this.play('slide'); }
  mantle() { this.play('mantle'); }
  dry() { this.play('dry_fire'); }
  switchWeapon() { this.play('weapon_switch'); }
  pump() { this.play('weapon_switch', 0.9, { jitter: 0.03 }); }
  bolt() { this.play('bolt_action'); }
  reloadOut() { this.play('reload_out'); }
  reloadIn() { this.play('reload_in'); }
  shell() { this.play('shell_insert', 1, { jitter: 0.08 }); }
  hurt() { if (this.due('hurt', 0.12)) this.play(Math.random() < 0.5 ? 'hurt_1' : 'hurt_2'); }
  shieldBreak() { this.play('shield_break'); }
  shieldHit(vol = 1) { if (this.due('shieldHit', 0.05)) this.play('shield_hit', vol, { jitter: 0.1 }); }
  shieldDown() { if (this.due('shieldDown', 0.3)) this.play('shield_down', 1, { jitter: 0.02 }); }
  lowHealth() { if (this.due('low', 2.6)) this.play('low_health', 1, { jitter: 0 }); }
  whiz() { if (this.due('whiz', 0.18)) this.play('whiz', 1, { jitter: 0.15 }); }
  pickup(kind = 'ammo') { this.play(PICKUP[kind] || 'pickup_ammo'); }
  drop() { this.play('item_drop'); }
  use(id) { this.play(id === 'shield' ? 'use_shield' : 'use_repair', 1, { jitter: 0 }); }
  pod() { this.play('pod_open'); }
  zone() { this.play('zone_alarm', 1, { jitter: 0 }); }
  zoneBurn() { if (this.due('burn', 0.9)) this.play('zone_burn'); }
  win() { this.play('win', 1, { jitter: 0 }); }
  lose() { this.play('lose', 1, { jitter: 0 }); }
  start() { this.play('match_start', 1, { jitter: 0 }); }
  // La interfaz tiene su propio bus: se oye también en pausa y en el menú.
  ui() { this.play('ui_click', 1, { jitter: 0, bus: this.uiBus }); }
  deny() { if (this.due('deny', 0.2)) this.play('ui_deny', 1, { jitter: 0, bus: this.uiBus }); }

  // --- Sonidos situados en el mundo -------------------------------------------
  // Bala que alcanza a un androide: se oye según lo lejos que esté.
  hitAt(head, x, y, z, vol = 1) { this.at(head ? 'hit_head' : 'hit_body', x, y, z, vol, 16, { every: 0.035, key: 'hit' }); }
  impactAt(kind, x, y, z) { this.at(`impact_${kind}`, x, y, z, 1, 11, { every: 0.06, jitter: 0.12 }); }
  killAt(x, y, z, vol = 1) { this.at('kill', x, y, z, vol, 30, { every: 0.05 }); }
  stepAt(surface, x, y, z) { this.at(`step_${surface}`, x, y, z, 0.8, 7, { every: 0.05, key: 'stepAt', jitter: 0.1, gain: GAIN.step }); }
  buildAt(x, y, z) { this.at('build_place', x, y, z, 1, 22, { every: 0.05, jitter: 0.1 }); }
  breakAt(x, y, z) { this.at('build_break', x, y, z, 1, 26, { every: 0.08, jitter: 0.1 }); }
  // Escudo de cualquier androide: chasquido al encajar un impacto y caída al agotarse.
  shieldHitAt(x, y, z, vol = 1) { this.at('shield_hit', x, y, z, vol, 16, { every: 0.04, jitter: 0.1 }); }
  shieldDownAt(x, y, z, vol = 1) { this.at('shield_down', x, y, z, vol, 24, { every: 0.08, jitter: 0.04 }); }
  // Drones y perros robot.
  droneShotAt(x, y, z, vol = 1) { this.at('drone_shot', x, y, z, vol, 24, { every: 0.05, jitter: 0.08 }); }
  dogBarkAt(x, y, z, vol = 1) { this.at('dog_bark', x, y, z, vol, 20, { every: 0.25, jitter: 0.1 }); }
  dogBiteAt(x, y, z, vol = 1) { this.at('dog_bite', x, y, z, vol, 12, { every: 0.1, jitter: 0.08 }); }
  dogRunAt(x, y, z, vol = 1) { this.at('dog_run', x, y, z, vol, 9, { every: 0.09, jitter: 0.12 }); } // una zancada por llamada
  npcDestroyAt(x, y, z, vol = 1) { this.at('npc_destroy', x, y, z, vol, 28, { every: 0.06, jitter: 0.06 }); }
  thunder(x, y, z) {
    if (!this.ctx) return;
    const f = this.from(x, y, z, 150);
    if (!this.due('thunder', 2.5)) return; // como mucho dos truenos solapados
    this.play(f.dist < 110 ? 'thunder_1' : 'thunder_2', 0.06 + 0.45 * f.vol, { jitter: 0.08, pan: f.pan, lowpass: Math.max(1400, f.lowpass * 4), delay: Math.min(1.4, f.dist / 340), bus: this.weatherBus });
  }

  // --- Bucles de efecto -------------------------------------------------------
  // Un bucle por nombre, compartido: `level` de 0 a 1 y balance. Hay que
  // renovarlo cada fotograma (o al menos cada medio segundo) mientras deba
  // sonar; si no, `listener()` lo apaga.
  loopLevel(name, level, pan = 0) {
    if (!this.ctx || !FX_LOOPS[name]) return;
    const now = this.ctx.currentTime;
    level = safe(level, 0, 1, 0);
    let loop = this.fxLoops[name];
    if (!loop) {
      const buffer = this.buf[name];
      if (!buffer || level <= 0) return;
      const src = this.ctx.createBufferSource(), gain = this.ctx.createGain();
      const panner = this.ctx.createStereoPanner ? this.ctx.createStereoPanner() : null;
      src.buffer = buffer;
      src.loop = true;
      gain.gain.value = 0;
      src.connect(gain);
      if (panner) gain.connect(panner).connect(this.ambientBus); else gain.connect(this.ambientBus);
      src.start(now, Math.random() * buffer.duration);
      loop = this.fxLoops[name] = { src, gain, panner, level: 0, pan: 0, touched: now };
    }
    loop.touched = now;
    level *= FX_LOOPS[name].level;
    if (Math.abs(level - loop.level) > 0.01 || (!level && loop.level)) { loop.level = level; this.ramp(loop.gain.gain, level, 0.12); }
    pan = safe(pan, -1, 1, 0);
    if (loop.panner && Math.abs(pan - loop.pan) > 0.03) { loop.pan = pan; loop.panner.pan.setTargetAtTime(pan, now, 0.1); }
  }

  // Viento de la caída libre: `level` de 0 (parado) a 1, según la velocidad.
  windFall(level = 1) { this.loopLevel('wind_fall', level); }

  // Zumbido de los drones: un solo bucle para todos, situado en el más cercano.
  // `where` ({x, y, z}) es ese dron; null si no queda ninguno.
  droneHum(where) {
    if (!where) { this.loopLevel('drone_hum', 0); return; }
    const f = this.from(where.x, where.y, where.z, 11);
    this.loopLevel('drone_hum', f.vol < 0.02 ? 0 : f.vol, f.pan);
  }

  stopLoops() {
    for (const name in this.fxLoops) this.loopLevel(name, 0);
    this.weather(null);
  }

  atmosphericNoise() {
    if (!this.atmosphereBuf) {
      const rate = this.ctx.sampleRate, raw = this.ctx.createBuffer(1, rate * 6, rate);
      const samples = raw.getChannelData(0);
      for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
      this.atmosphereBuf = loopable(this.ctx, raw, 1, null);
    }
    return this.atmosphereBuf;
  }

  // Lluvia y aire sintetizados: solo ruido filtrado suave, sin voces ni cantos.
  // Se crean como máximo tres fuentes y se reutilizan al cambiar de bioma.
  weather(weights) {
    if (!this.ctx) return;
    for (const [key, config] of Object.entries(WEATHER)) {
      const level = safe(weights?.[key], 0, 1, 0) * config.level;
      let loop = this.weatherLoops[key];
      if (!loop && level > 0) {
        const source = this.ctx.createBufferSource(), filter = this.ctx.createBiquadFilter(), gain = this.ctx.createGain();
        source.buffer = this.atmosphericNoise(); source.loop = true;
        filter.type = config.type; filter.frequency.value = config.frequency; filter.Q.value = 0.3;
        gain.gain.value = 0;
        source.connect(filter).connect(gain).connect(this.weatherBus);
        source.start(this.ctx.currentTime, Math.random() * 0.5);
        loop = this.weatherLoops[key] = { source, filter, gain, level: 0 };
      }
      if (loop && (Math.abs(level - loop.level) > 0.001 || (!level && loop.level))) {
        loop.level = level;
        this.ramp(loop.gain.gain, level, 0.5);
      }
    }
  }

  // --- Ambiente ---------------------------------------------------------------
  // Oleaje de costa sin grabaciones; el resto del aire lo aporta el clima.
  // null lo silencia al salir de la partida.
  ambience(weights) {
    this.ambientTarget = weights;
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const target = safe(weights?.ocean, 0, 1, 0) * 0.085 * (0.75 + 0.25 * Math.sin(now * 0.42));
    let loop = this.loops.ocean;
    if (!loop && target > 0) {
      const src = this.ctx.createBufferSource(), filter = this.ctx.createBiquadFilter(), gain = this.ctx.createGain();
      src.buffer = this.atmosphericNoise(); src.loop = true;
      filter.type = 'lowpass'; filter.frequency.value = 850; filter.Q.value = 0.3;
      gain.gain.value = 0;
      src.connect(filter).connect(gain).connect(this.ambientBus);
      src.start(now, 1.5);
      loop = this.loops.ocean = { src, filter, gain, target: 0 };
    }
    if (loop && (Math.abs(target - loop.target) > 0.001 || (!target && loop.target))) {
      loop.target = target;
      this.ramp(loop.gain.gain, target, 0.7);
    }
  }

  // --- Música -----------------------------------------------------------------
  // Pistas con nombre ('menu', 'game', 'final'); cada una con su ganancia sobre
  // `musicBus`, que no pasa por `gameBus`: la música sigue en pausa.
  setMusic(name, url) {
    this.tracks[name] = { url, level: MUSIC[name] ?? 0.25, gain: null, node: null, buffer: null, loading: null, stopT: 0 };
  }

  // Deja sonando la pista `name` (null o desconocida: silencio) con un fundido
  // cruzado. Antes del primer gesto del usuario el navegador no deja sonar
  // nada: se recuerda y arranca en `init()`. Las pistas se cargan al pedirlas.
  music(name) {
    name = name && this.tracks[name] ? name : null;
    this.musicWanted = name;
    if (!this.ctx || name === this.musicNow) return;
    this.musicNow = name;
    for (const key in this.tracks) this.fadeTrack(key, key === name);
  }

  fadeTrack(key, on) {
    const t = this.tracks[key];
    if (on) {
      if (t.stopT) { clearTimeout(t.stopT); t.stopT = 0; }
      if (!t.buffer) { this.loadTrack(key); return; } // sonará en cuanto llegue
      if (!t.gain) {
        t.gain = this.ctx.createGain();
        t.gain.gain.value = 0;
        t.gain.connect(this.musicBus);
      }
      if (!t.node) {
        t.node = this.ctx.createBufferSource();
        t.node.buffer = t.buffer;
        t.node.loop = true;
        t.node.connect(t.gain);
        t.node.start();
      }
      this.ramp(t.gain.gain, t.level, 0.9);
    } else if (t.node) {
      this.ramp(t.gain.gain, 0, 0.5);
      // Ya en silencio se para: la próxima vez empieza desde el principio.
      if (!t.stopT) t.stopT = setTimeout(() => {
        t.stopT = 0;
        if (this.musicWanted === key || !t.node) return;
        try { t.node.stop(); } catch { /* ya estaba parada */ }
        t.node.disconnect();
        t.node = null;
      }, 3000);
    }
  }

  loadTrack(key) {
    const t = this.tracks[key];
    if (!t || t.buffer || !this.ctx) return Promise.resolve();
    if (!t.loading) {
      t.loading = fetch(t.url)
        .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.arrayBuffer(); })
        .then((data) => this.ctx.decodeAudioData(data))
        .then((audio) => {
          t.buffer = loopable(this.ctx, audio, 3, null);
          if (this.musicWanted === key && this.musicNow === key) this.fadeTrack(key, true);
        })
        .catch((error) => console.warn(`No se pudo cargar la música (${key}):`, error));
    }
    return t.loading;
  }

  // Va cargando pistas de fondo, de una en una, para que no haya hueco al pedirlas.
  preloadMusic(...names) {
    for (const name of names) this.preloads.add(name);
    if (this.ctx) this.runPreloads();
  }

  runPreloads() {
    for (const name of this.preloads) this.preloading = this.preloading.then(() => this.loadTrack(name));
    this.preloads.clear();
  }

  // Aparta la música un instante (disparo propio) para que el golpe se lea.
  duck(amount = 1) {
    if (!this.ctx || !this.musicWanted || !this.due('duck', 0.08)) return;
    const g = this.musicBus.gain, now = this.ctx.currentTime;
    if (g.cancelAndHoldAtTime) g.cancelAndHoldAtTime(now); else g.cancelScheduledValues(now);
    g.setTargetAtTime(1 - 0.4 * safe(amount, 0, 1, 0), now, 0.02);
    g.setTargetAtTime(1, now + 0.14, 0.45);
  }
}
