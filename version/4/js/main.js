// ANILLO CERO — arranque, bucle principal y reglas de la partida.
import * as THREE from 'three';
import { Input, requestGamePointerLock } from './input.js';
import { World, buildArena } from './world.js';
import { BuildSystem } from './build.js';
import { Player } from './player.js';
import { Bot } from './bots.js';
import { Items } from './items.js';
import { Zone } from './zone.js';
import { FX } from './fx.js';
import { Hud } from './hud.js';
import { Sfx } from './audio.js';
import { Assets } from './assets.js';
import { makeIcons } from './icons.js';
import { biomeAt, coastRadius } from './terrain.js';
import { damp, lerp, PLAYERS } from './util.js';

const $ = (id) => document.getElementById(id);
const canvas = $('game');
const params = new URLSearchParams(location.search);
const NO_LOCK = params.has('nolock'); // para pruebas automáticas sin captura de puntero

// Ajustes del menú, recordados entre sesiones.
const settings = { music: true, fx: true, volume: 45 };
try {
  Object.assign(settings, JSON.parse(localStorage.getItem('anillo.ajustes') || '{}'));
} catch { /* almacenamiento no disponible: se usan los valores por defecto */ }
function saveSettings() {
  try { localStorage.setItem('anillo.ajustes', JSON.stringify(settings)); } catch { /* sin almacenamiento */ }
}

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;

const input = new Input();
input.freeLook = NO_LOCK;
const hud = new Hud();
const sfx = new Sfx();
sfx.volume = settings.volume / 100;
sfx.setMusic('assets/audio/menu_music.mp3');
const assets = new Assets();
const SUN_DIR = new THREE.Vector3(0.55, 0.62, 0.35).normalize();
const FOG_CLEAR = new THREE.Color(0xb6d4d8), FOG_STORM = new THREE.Color(0x5a1f24);

// Posprocesado: la escena se dibuja en alto rango y un pase de resplandor hace
// brillar luces, trazadoras, chispas y la tormenta. Si los módulos no cargan o
// se desactiva en el menú, se dibuja directamente.
let post = null;
async function createPost() {
  const [{ EffectComposer }, { RenderPass }, { UnrealBloomPass }, { OutputPass }] = await Promise.all([
    import('../vendor/addons/postprocessing/EffectComposer.js'),
    import('../vendor/addons/postprocessing/RenderPass.js'),
    import('../vendor/addons/postprocessing/UnrealBloomPass.js'),
    import('../vendor/addons/postprocessing/OutputPass.js'),
  ]);
  const target = new THREE.WebGLRenderTarget(innerWidth, innerHeight, { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, target);
  const renderPass = new RenderPass(new THREE.Scene(), new THREE.PerspectiveCamera());
  const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.42, 0.5, 1.25);
  composer.addPass(renderPass);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  composer.setPixelRatio(renderer.getPixelRatio());
  composer.setSize(innerWidth, innerHeight);
  return { composer, renderPass, bloom };
}
createPost().then((p) => { post = p; window.__post = p; }).catch((error) => console.warn('Posprocesado no disponible:', error));

function makeSky() {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { sun: { value: SUN_DIR }, storm: { value: 0 } },
    vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    // Colores en espacio lineal: pasan por el mismo mapeo de tonos que el resto.
    fragmentShader: `
      varying vec3 vDir; uniform vec3 sun; uniform float storm;
      void main(){
        vec3 d = normalize(vDir);
        float h = d.y;
        vec3 hor = vec3(0.80, 0.83, 0.70), mid = vec3(0.15, 0.46, 0.76), top = vec3(0.016, 0.115, 0.38);
        vec3 c = mix(hor, mid, smoothstep(0.0, 0.28, h));
        c = mix(c, top, smoothstep(0.2, 0.8, h));
        c = mix(c, hor * 0.92, 1.0 - smoothstep(-0.2, 0.0, h));
        float s = max(dot(d, sun), 0.0);
        c += vec3(1.0, 0.85, 0.6) * pow(s, 220.0) * 6.0 + vec3(1.0, 0.55, 0.35) * pow(s, 8.0) * 0.3;
        // Dentro de la tormenta el cielo se cierra en rojo oscuro.
        vec3 dark = mix(vec3(0.42, 0.10, 0.07), vec3(0.07, 0.012, 0.035), smoothstep(-0.1, 0.7, h));
        c = mix(c, dark, storm * 0.86);
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(700, 32, 16), mat);
  m.frustumCulled = false;
  return m;
}

// Mezcla de sonido ambiente según dónde está el jugador y lo cerca que tiene la tormenta.
function ambienceAt(x, z, zone) {
  const biome = biomeAt(x, z);
  const inland = coastRadius(Math.atan2(z, x)) - Math.hypot(x, z);
  return {
    ocean: Math.max(0, Math.min(1, 1 - inland / 50)),
    birds: biome === 'forest' ? 1 : biome === 'meadow' ? 0.45 : 0,
    meadow: biome === 'meadow' ? 1 : biome === 'compound' || biome === 'forest' ? 0.3 : 0,
    snow: biome === 'snow' ? 1 : 0,
    desert: biome === 'desert' ? 1 : 0,
    compound: biome === 'compound' ? 1 : 0,
    storm: Math.max(0, Math.min(1, 1 - zone.margin(x, z) / 38)),
  };
}

class Game {
  constructor(mode) {
    this.mode = mode;
    this.assets = assets;
    this.input = input;
    this.hud = hud;
    this.sfx = sfx;
    this.time = 0;
    this.over = false;
    this.overT = 0;
    this.ambientT = 0;
    this.stormK = 0; // 0 a salvo, 1 dentro de la tormenta (se suaviza)

    const scene = this.scene = new THREE.Scene();
    scene.fog = new THREE.Fog(FOG_CLEAR.getHex(), 150, 540);
    this.camera = new THREE.PerspectiveCamera(72, innerWidth / innerHeight, 0.1, 900);
    this.sky = makeSky();
    scene.add(this.sky);
    this.hemi = new THREE.HemisphereLight(0xc8e6ff, 0x737558, 1.65);
    scene.add(this.hemi);
    const sun = this.sun = new THREE.DirectionalLight(0xffe5bc, 2.6);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera;
    sc.left = -55; sc.right = 55; sc.top = 55; sc.bottom = -55; sc.near = 1; sc.far = 260;
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.04;
    scene.add(sun, sun.target);

    this.world = new World(scene);
    buildArena(this.world, scene, (Math.random() * 1e9) | 0, mode, assets);
    this.fx = new FX(scene, this.camera, $('floaters'), this.world);
    this.actors = [];
    this.build = mode === 'build' ? new BuildSystem(this) : null;

    // El jugador empieza en el punto más apartado de los demás: unos segundos
    // para orientarse antes del primer tiroteo.
    const spawns = this.world.spawns.slice(0, PLAYERS);
    let own = 0, room = -1;
    spawns.forEach((s, i) => {
      let nearest = Infinity;
      spawns.forEach((o, j) => { if (i !== j) nearest = Math.min(nearest, Math.hypot(s.x - o.x, s.z - o.z)); });
      if (nearest > room) { room = nearest; own = i; }
    });
    this.player = new Player(this, spawns[own]);
    this.actors.push(this.player);
    this.bots = [];
    spawns.forEach((spawn, i) => {
      if (i === own) return;
      const bot = new Bot(this, this.bots.length, spawn);
      this.bots.push(bot);
      this.actors.push(bot);
    });
    this.items = new Items(this);
    this.zone = new Zone(this, (Math.random() - 0.5) * 30, (Math.random() - 0.5) * 30);
    hud.start(this);
    this.player.updateCamera(0.016);
  }

  get aliveCount() {
    let n = 0;
    for (const a of this.actors) if (a.alive) n++;
    return n;
  }

  update(dt) {
    this.time += dt;
    this.world.update?.(dt, this.time);
    this.player.update(dt);
    for (const b of this.bots) b.update(dt);
    if (this.build) this.build.update(dt);
    this.items.update(dt);
    this.zone.update(dt);

    // Dentro de la tormenta la niebla se cierra y todo se tiñe de rojo.
    const cam = this.camera.position, p = this.player.body;
    this.stormK = damp(this.stormK, this.zone.outside(cam.x, cam.z) ? 1 : 0, 2.2, dt);
    const k = this.stormK, fog = this.scene.fog;
    fog.color.lerpColors(FOG_CLEAR, FOG_STORM, k);
    fog.near = lerp(150, 28, k);
    fog.far = lerp(540, 230, k);
    this.hemi.intensity = lerp(1.65, 1.0, k);
    this.sun.intensity = lerp(2.6, 1.1, k);
    this.sky.material.uniforms.storm.value = k;

    this.fx.update(dt, { biome: biomeAt(cam.x, cam.z), storm: k });
    hud.update(dt);

    this.sun.target.position.set(p.x, p.y, p.z);
    this.sun.position.set(p.x + SUN_DIR.x * 120, p.y + SUN_DIR.y * 120, p.z + SUN_DIR.z * 120);
    this.sky.position.copy(cam);

    sfx.listener(cam.x, cam.y, cam.z, this.player.yaw);
    this.ambientT -= dt;
    if (this.ambientT <= 0) { this.ambientT = 0.3; sfx.ambience(ambienceAt(p.x, p.z, this.zone)); }
    sfx.wildlife(dt);
    if (this.player.alive && this.player.health <= 30 && !this.over) sfx.lowHealth();

    if (this.over) {
      this.overT += dt;
      if (this.overT > 1.4 && !this.shown) { this.shown = true; showEnd(this); }
    }
  }

  // --- Reglas ---
  damageActor(victim, amount, attacker, head, point) {
    if (!victim.alive || victim.flying || (this.over && victim.isPlayer)) return;
    const hadShield = victim.shield > 0;
    const s = Math.min(victim.shield, amount);
    victim.shield -= s;
    victim.health -= amount - s;
    const dead = victim.health <= 0;
    if (attacker && attacker.isPlayer) {
      hud.hitmarker(head, dead);
      if (point) this.fx.damageNumber(point, amount, head, hadShield);
    }
    if (victim.isPlayer) {
      let angle = null;
      if (attacker) {
        const dx = attacker.body.x - victim.body.x, dz = attacker.body.z - victim.body.z, y = victim.yaw;
        angle = Math.atan2(dx * Math.cos(y) - dz * Math.sin(y), -dx * Math.sin(y) - dz * Math.cos(y));
      }
      hud.hurt(amount, angle);
      this.player.addShake(Math.min(0.5, amount * 0.02));
      if (attacker) sfx.hurt(); else sfx.zoneBurn();
      if (hadShield && victim.shield <= 0) sfx.shieldBreak();
    } else {
      victim.onDamaged(attacker);
      // El impacto suena donde ocurre: fuerte de cerca, apagado y con retardo de lejos.
      if (point) sfx.hitAt(head, point.x, point.y, point.z, attacker && attacker.isPlayer ? 1 : 0.6);
    }
    if (dead) this.kill(victim, attacker);
  }

  kill(victim, attacker) {
    victim.alive = false;
    victim.health = 0;
    victim.die();
    const b = victim.body;
    if (attacker) {
      attacker.kills++;
      hud.feed(`<b>${attacker.name}</b> eliminó a <b>${victim.name}</b>`, attacker.isPlayer || victim.isPlayer);
    } else hud.feed(`<b>${victim.name}</b> cayó en la tormenta`, victim.isPlayer);
    if (!victim.isPlayer) {
      // El rival suelta su arma, munición y a veces un consumible.
      this.items.dropLoot(b.x, b.y, b.z, { weapon: { id: victim.def.id, mag: Math.max(1, victim.mag) } });
      sfx.killAt(b.x, b.y + 1, b.z, attacker && attacker.isPlayer ? 1 : 0.85);
      const pb = this.player.body, near = Math.hypot(pb.x - b.x, pb.z - b.z);
      if (near < 16) this.player.addShake(0.5 * (1 - near / 16));
    }
    const alive = this.aliveCount;
    if (victim.isPlayer) this.finish(false, alive + 1);
    else if (alive === 1 && this.player.alive) this.finish(true, 1);
  }

  finish(win, rank) {
    if (this.over) return;
    this.over = true;
    this.win = win;
    this.rank = rank;
    if (win) sfx.win(); else sfx.lose();
  }

  onBuilt(piece) {
    const m = piece.mesh.position;
    sfx.buildAt(m.x, m.y, m.z);
    this.fx.sparkle(m.x, m.y, m.z, 0xb48cff, 5);
  }

  onBroken(piece) {
    const m = piece.mesh.position;
    sfx.breakAt(m.x, m.y, m.z);
  }

  dispose() {
    this.fx.clear();
    const geometries = new Set(), materials = new Set(), textures = new Set();
    this.scene.traverse((o) => {
      if (o.isInstancedMesh) o.dispose();
      if (o.geometry) geometries.add(o.geometry);
      if (o.material) {
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of mats) {
          materials.add(m);
          for (const value of Object.values(m)) if (value?.isTexture) textures.add(value);
        }
      }
    });
    for (const texture of textures) texture.dispose();
    for (const material of materials) material.dispose();
    for (const geometry of geometries) geometry.dispose();
    this.sun.shadow.dispose();
  }
}

// ---------------------------------------------------------------------------
// Estados: menú → jugando ⇄ pausa → fin
// ---------------------------------------------------------------------------
let game = null;
let state = 'menu';
let lastMode = 'build';

function show(id, on) { $(id).classList.toggle('hidden', !on); }

let pointerLockPending = false;
async function lockPointer() {
  if (NO_LOCK || input.locked || pointerLockPending) return;
  pointerLockPending = true;
  try {
    await requestGamePointerLock(canvas);
  } catch {
    pause(); // La partida no avanza sin control del ratón si se rechaza la captura.
  } finally {
    pointerLockPending = false;
  }
}

function startMatch(mode) {
  lastMode = mode;
  sfx.init();
  sfx.music(false);
  if (game) game.dispose();
  game = new Game(mode);
  // La primera vez las muestras aún se están decodificando.
  const started = game;
  sfx.decoding?.then(() => { if (game === started && started.time < 4) sfx.start(); });
  window.__game = game;
  show('menu', false); show('end', false); show('pause', false);
  input.clear();
  input.enabled = true;
  state = 'playing';
  lockPointer();
}

function pause() {
  if (state !== 'playing') return;
  state = 'paused';
  sfx.ambience(null);
  input.enabled = false;
  input.clear();
  show('pause', true);
}

function resume() {
  if (state !== 'paused') return;
  show('pause', false);
  input.clear();
  input.enabled = true;
  state = 'playing';
  lockPointer();
}

function toMenu() {
  state = 'menu';
  sfx.ambience(null);
  sfx.music(settings.music);
  input.enabled = false;
  hud.hide();
  show('pause', false); show('end', false); show('menu', true);
  if (document.pointerLockElement) document.exitPointerLock();
}

function showEnd(g) {
  state = 'ended';
  input.enabled = false;
  input.clear();
  if (document.pointerLockElement) document.exitPointerLock();
  const t = $('endtitle');
  t.textContent = g.win ? 'VICTORIA' : 'ELIMINADO';
  t.className = g.win ? 'win' : 'lose';
  $('endsub').textContent = g.win
    ? `Último androide en pie · ${g.player.kills} bajas`
    : `Puesto n.º ${g.rank} de ${g.actors.length} · ${g.player.kills} bajas`;
  show('end', true);
}

// --- Menú: modos, ajustes y carga ---
const modeButtons = [...document.querySelectorAll('.mode')];
modeButtons.forEach((b) => b.addEventListener('click', () => startMatch(b.dataset.mode)));
document.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => sfx.ui()));

const optMusic = $('opt-music'), optFx = $('opt-fx'), optVolume = $('opt-volume');
function showSettings() {
  optMusic.textContent = `Música: ${settings.music ? 'sí' : 'no'}`;
  optMusic.setAttribute('aria-pressed', String(settings.music));
  optFx.textContent = `Efectos: ${settings.fx ? 'altos' : 'básicos'}`;
  optFx.setAttribute('aria-pressed', String(settings.fx));
  optVolume.value = settings.volume;
}
optMusic.addEventListener('click', () => {
  settings.music = !settings.music;
  sfx.init();
  if (state === 'menu') sfx.music(settings.music);
  showSettings(); saveSettings();
});
optFx.addEventListener('click', () => { settings.fx = !settings.fx; showSettings(); saveSettings(); });
optVolume.addEventListener('input', () => {
  settings.volume = Number(optVolume.value);
  sfx.setVolume(settings.volume / 100);
  saveSettings();
});
showSettings();

// El navegador puede no dejar sonar nada hasta el primer gesto: la música del
// menú se pide y se va cargando ya, y si hace falta arranca con el primer clic o tecla.
sfx.music(settings.music);
try { sfx.init(); } catch { /* sin audio hasta el primer gesto */ }
const firstGesture = () => { sfx.init(); };
addEventListener('pointerdown', firstGesture, { once: true });
addEventListener('keydown', firstGesture, { once: true });

// Modelos, texturas y sonidos se cargan antes de poder empezar. Si alguno
// falla, el juego arranca igualmente con sus formas básicas.
const loadingEl = $('loading'), loadFill = $('loadfill'), loadText = $('loadtext');
modeButtons.forEach((b) => { b.disabled = true; });
assets.load((progress) => {
  loadFill.style.width = `${Math.round(progress * 100)}%`;
  loadText.textContent = `Cargando recursos… ${Math.round(progress * 100)} %`;
})
  .catch((error) => console.warn('No se pudieron cargar los recursos:', error))
  .then(() => {
    sfx.setSources(assets.audio);
    if (sfx.ctx) sfx.init(); // ya hubo un gesto: empezar a decodificar
    try { hud.setIcons(makeIcons(assets)); } catch (error) { console.warn('No se pudieron crear los iconos:', error); }
    modeButtons.forEach((b) => { b.disabled = false; });
    loadingEl.classList.add('done');
    loadText.textContent = assets.failed.length ? `Faltan ${assets.failed.length} recursos; se usarán formas básicas en su lugar.` : '';
    loadingEl.classList.toggle('hidden', !assets.failed.length);
    window.__assets = assets;
  });

$('resume').addEventListener('click', resume);
$('quit').addEventListener('click', toMenu);
$('again').addEventListener('click', () => startMatch(lastMode));
$('tomenu').addEventListener('click', toMenu);
canvas.addEventListener('click', () => { if (state === 'playing' && !input.locked) lockPointer(); });

document.addEventListener('pointerlockchange', () => {
  input.setLocked(document.pointerLockElement === canvas);
  if (!input.locked && state === 'playing' && !NO_LOCK) pause();
});
document.addEventListener('pointerlockerror', () => {
  // Las versiones antiguas informan errores por evento, sin devolver Promise.
  if (!pointerLockPending && !input.locked && !NO_LOCK) pause();
});
addEventListener('keydown', (e) => {
  if (e.code === 'Escape' && NO_LOCK) { if (state === 'playing') pause(); else if (state === 'paused') resume(); }
});
addEventListener('blur', () => { if (!NO_LOCK) pause(); });

function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  if (post) post.composer.setSize(innerWidth, innerHeight);
  if (game) { game.camera.aspect = innerWidth / innerHeight; game.camera.updateProjectionMatrix(); }
}
addEventListener('resize', resize);

let last = performance.now(), postSize = '';
function frame(now) {
  const dt = Math.min((now - last) / 1000, 1 / 30);
  last = now;
  if (game) {
    if (state === 'playing' || state === 'ended') game.update(dt);
    if (post && settings.fx) {
      const size = `${innerWidth}x${innerHeight}`;
      if (size !== postSize) { postSize = size; post.composer.setSize(innerWidth, innerHeight); }
      post.renderPass.scene = game.scene;
      post.renderPass.camera = game.camera;
      post.composer.render(dt);
    } else renderer.render(game.scene, game.camera);
  }
  input.endFrame();
  requestAnimationFrame(frame);
}

resize();
requestAnimationFrame(frame);
window.__state = () => state;
window.__renderer = renderer; // para medir rendimiento desde la consola
window.__settings = settings;
