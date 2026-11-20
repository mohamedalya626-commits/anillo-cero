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
import { Sfx, matchTrack } from './audio.js';
import { Assets, MUSIC_TRACKS } from './assets.js';
import { makeIcons } from './icons.js';
import { biomeAt, coastRadius } from './terrain.js';
import { clamp, damp, lerp, PLAYERS, isShared } from './util.js';
import { DROP } from './drop.js';
import { applyDamage } from './shield.js';
import { spawnNpcs, updateNpcs } from './npcs.js';
import { getDifficulty } from './difficulty.js';
import { normalizeSoundSettings, SOUND_CHANNELS, SOUND_DEFAULTS } from './sound-settings.js';
import { Weather } from './weather.js';

const $ = (id) => document.getElementById(id);
const canvas = $('game');
const params = new URLSearchParams(location.search);
const NO_LOCK = params.has('nolock'); // para pruebas automáticas sin captura de puntero
const NO_DROP = params.has('nodrop'); // todos empiezan ya en el suelo, sin lanzamiento

// Ajustes del menú, recordados entre sesiones.
const settings = { music: true, fx: true, volume: 45, difficulty: 'normal' };
try {
  Object.assign(settings, JSON.parse(localStorage.getItem('anillo.ajustes') || '{}'));
} catch { /* almacenamiento no disponible: se usan los valores por defecto */ }
// Lo guardado puede venir de una versión antigua o de una escritura a medias.
settings.music = !!settings.music;
settings.fx = !!settings.fx;
settings.volume = Number.isFinite(+settings.volume) ? Math.min(100, Math.max(0, +settings.volume)) : 45;
settings.difficulty = getDifficulty(settings.difficulty).id;
settings.sound = normalizeSoundSettings(settings.sound, { volume: settings.volume });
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
sfx.setMix(settings.sound);
for (const [name, file] of Object.entries(MUSIC_TRACKS)) sfx.setMusic(name, `assets/audio/${file}.mp3`);
const assets = new Assets();
const SUN_DIR = new THREE.Vector3(0.55, 0.62, 0.35).normalize();
const FOG_CLEAR = new THREE.Color(0xb6d4d8), FOG_STORM = new THREE.Color(0x5a1f24);
const _viewProj = new THREE.Matrix4();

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
    uniforms: { sun: { value: SUN_DIR }, storm: { value: 0 }, time: { value: 0 } },
    vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    // Colores en espacio lineal: pasan por el mismo mapeo de tonos que el resto.
    fragmentShader: `
      varying vec3 vDir; uniform vec3 sun; uniform float storm; uniform float time;
      float cloudHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float cloudNoise(vec2 p) {
        vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(cloudHash(i), cloudHash(i + vec2(1,0)), f.x),
          mix(cloudHash(i + vec2(0,1)), cloudHash(i + vec2(1,1)), f.x), f.y);
      }
      void main(){
        vec3 d = normalize(vDir);
        float h = d.y;
        vec3 hor = vec3(0.80, 0.83, 0.70), mid = vec3(0.15, 0.46, 0.76), top = vec3(0.016, 0.115, 0.38);
        vec3 c = mix(hor, mid, smoothstep(0.0, 0.28, h));
        c = mix(c, top, smoothstep(0.2, 0.8, h));
        c = mix(c, hor * 0.92, 1.0 - smoothstep(-0.2, 0.0, h));
        float s = max(dot(d, sun), 0.0);
        c += vec3(1.0, 0.85, 0.6) * pow(s, 220.0) * 6.0 + vec3(1.0, 0.55, 0.35) * pow(s, 8.0) * 0.3;
        // Bancos de nubes de ceniza, iluminados en sus bordes; el reloj se pausa con la partida.
        vec2 cloudUv = d.xz / max(0.18, d.y + 0.35) * 2.0 + vec2(time * 0.004, time * 0.0015);
        float clouds = cloudNoise(cloudUv) * 0.58 + cloudNoise(cloudUv * 2.2) * 0.28 + cloudNoise(cloudUv * 5.1) * 0.14;
        float veil = smoothstep(0.38, 0.7, clouds) * smoothstep(-0.03, 0.18, h);
        vec3 cloudColor = mix(vec3(0.15,0.20,0.25), vec3(0.63,0.59,0.48), pow(s, 5.0));
        c = mix(c, cloudColor, veil * 0.76);
        // Dentro de la tormenta el cielo se cierra en rojo oscuro.
        vec3 dark = mix(vec3(0.42, 0.10, 0.07), vec3(0.07, 0.012, 0.035), smoothstep(-0.1, 0.7, h));
        c = mix(c, dark, storm * 0.86);
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(1200, 32, 16), mat);
  m.frustumCulled = false;
  return m;
}

// Mezcla de sonido ambiente según dónde está el jugador y lo cerca que tiene la tormenta.
function ambienceAt(x, z, zone) {
  const biome = biomeAt(x, z);
  const inland = coastRadius(Math.atan2(z, x)) - Math.hypot(x, z);
  return {
    ocean: Math.max(0, Math.min(1, 1 - inland / 50)),
    // El bosque no tiene bucle propio: suena el viento del prado, algo más contenido.
    meadow: biome === 'meadow' ? 1 : biome === 'forest' ? 0.85 : biome === 'compound' ? 0.3 : 0,
    snow: biome === 'snow' ? 1 : 0,
    desert: biome === 'desert' ? 1 : 0,
    compound: biome === 'compound' ? 1 : 0,
    storm: Math.max(0, Math.min(1, 1 - zone.margin(x, z) / 38)),
  };
}

class Game {
  constructor(mode) {
    this.mode = mode;
    this.difficulty = getDifficulty(settings.difficulty);
    this.inventoryOpen = false;
    this.assets = assets;
    this.input = input;
    this.hud = hud;
    this.sfx = sfx;
    this.time = 0;
    this.matchT = 0; // tiempo de partida: empieza a contar cuando el jugador toma tierra
    this.dropT = 0;  // segundos que lleva el jugador cayendo
    this.over = false;
    this.overT = 0;
    this.ambientT = 0;
    this.stormK = 0; // 0 a salvo, 1 dentro de la tormenta (se suaviza)
    this.frame = 0;  // contador de fotogramas: reparte el trabajo de los rivales lejanos
    this.frustum = new THREE.Frustum(); // lo que ve la cámara, para su nivel de detalle

    const scene = this.scene = new THREE.Scene();
    scene.fog = new THREE.Fog(FOG_CLEAR.getHex(), 150, 540);
    this.camera = new THREE.PerspectiveCamera(72, innerWidth / innerHeight, 0.1, 1600);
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
    // Lanzamiento: nadie llega en vehículo. Todos aparecen en caída libre, cada
    // uno cerca de la vertical de su punto de aterrizaje y a distinta altura.
    if (!NO_DROP) {
      const at = { x: 0, z: 0, r: 0.38, vx: 0, vz: 0 };
      const above = (spot, far) => {
        const a = Math.random() * Math.PI * 2, d = far * (0.3 + 0.7 * Math.random());
        at.x = spot.x + Math.cos(a) * d; at.z = spot.z + Math.sin(a) * d;
        this.world.constrainPosition(at); // nunca sobre el mar
        return at;
      };
      const ps = spawns[own];
      above(ps, 12);
      this.player.startDrop(at.x, DROP.ALT, at.z);
      for (const bot of this.bots) {
        const spot = { x: bot.body.x, z: bot.body.z };
        above(spot, 40);
        bot.startDrop(at.x, DROP.ALT + (Math.random() * 2 - 1) * DROP.ALT_SPREAD, at.z, spot);
      }
    }
    this.items = new Items(this);
    this.weather = new Weather(scene, this.camera, this.world);
    // Máquinas sin bando: van al final de `actors` (se les puede disparar y la
    // tormenta las quema), pero nunca entran en `bots` ni en el recuento.
    this.npcsAwake = false;
    this.npcs = spawnNpcs(this, spawns[own]);
    for (const npc of this.npcs) this.actors.push(npc);
    this.zone = new Zone(this, (Math.random() - 0.5) * 30, (Math.random() - 0.5) * 30);
    hud.start(this);
    this.player.updateCamera(0.016);
  }

  // El jugador sigue en el aire: la tormenta y la tregua de los rivales esperan.
  get dropping() { return !!this.player.drop && this.dropT < DROP.CAP; }

  setInventoryOpen(open) {
    open = !!open;
    if (open && (state !== 'playing' || !this.player.alive || this.over)) return;
    if (this.inventoryOpen === open) return;
    this.inventoryOpen = open;
    input.setGameplayBlocked(open);
    this.player.setInventoryOpen(open);
    hud.setInventoryOpen(open);
    document.body.classList.toggle('inventory-open', open);
    if (open) {
      if (document.pointerLockElement) {
        inventoryUnlockPending = true;
        document.exitPointerLock();
      }
    } else if (state === 'playing') lockPointer();
  }

  // Participantes en pie: los drones y los sabuesos no cuentan.
  get aliveCount() {
    let n = 0;
    for (const a of this.actors) if (a.alive && !a.npc) n++;
    return n;
  }

  update(dt) {
    this.time += dt;
    this.world.update?.(dt, this.time);
    this.player.update(dt);
    if (this.dropping) this.dropT += dt; else this.matchT += dt;
    this.frame++;
    this.camera.updateMatrixWorld();
    this.frustum.setFromProjectionMatrix(_viewProj.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse));
    for (const b of this.bots) b.update(dt);
    updateNpcs(this, dt);
    if (this.build) this.build.update(dt);
    this.items.update(dt);
    this.zone.update(dt);

    // Dentro de la tormenta la niebla se cierra y todo se tiñe de rojo.
    const cam = this.camera.position, p = this.player.body;
    this.stormK = damp(this.stormK, this.zone.outside(cam.x, cam.z) ? 1 : 0, 2.2, dt);
    const k = this.stormK, fog = this.scene.fog;
    fog.color.lerpColors(FOG_CLEAR, FOG_STORM, k);
    const altitude = Math.max(0, cam.y - this.world.groundHeight(cam.x, cam.z));
    const aerialView = clamp((altitude - 35) / 200, 0, 1);
    fog.near = lerp(lerp(150, 420, aerialView), 28, k);
    fog.far = lerp(lerp(780, 1400, aerialView), 230, k);
    this.hemi.intensity = lerp(1.65, 1.0, k);
    this.sun.intensity = lerp(2.6, 1.1, k);
    this.sky.material.uniforms.storm.value = k;
    this.sky.material.uniforms.time.value = this.time;

    this.fx.update(dt, { biome: biomeAt(cam.x, cam.z), storm: k });
    this.weather.update(dt, { biome: biomeAt(cam.x, cam.z), storm: k, falling: !!this.player.drop });
    this.fx.updateShields(this.actors, dt, this.player.scoped);
    hud.update(dt);

    // Durante la caída las sombras se centran en el suelo que hay debajo, no en el cielo.
    const sy = this.player.drop ? this.world.groundHeight(p.x, p.z) : p.y;
    this.sun.target.position.set(p.x, sy, p.z);
    this.sun.position.set(p.x + SUN_DIR.x * 120, sy + SUN_DIR.y * 120, p.z + SUN_DIR.z * 120);
    this.sky.position.copy(cam);

    sfx.listener(cam.x, cam.y, cam.z, this.player.yaw);
    this.ambientT -= dt;
    if (this.ambientT <= 0) {
      this.ambientT = 0.3;
      sfx.ambience(ambienceAt(p.x, p.z, this.zone));
      sfx.weather({ rain: this.weather.rain, snow: this.weather.snow, wind: this.stormK * 0.5 });
      applyMusic(); // la pista intensa entra con la tercera fase o con pocos en pie
    }
    if (this.player.alive && this.player.health <= 30 && !this.over) sfx.lowHealth();

    if (this.over) {
      this.overT += dt;
      if (this.overT > 1.4 && !this.shown) { this.shown = true; showEnd(this); }
    }
  }

  // --- Reglas ---
  damageActor(victim, amount, attacker, head, point) {
    if (!victim.alive || victim.flying || victim.drop || (this.over && victim.isPlayer)) return; // en la caída nadie recibe daño
    const { absorbed, toHealth, had: hadShield, broke, dead } = applyDamage(victim, amount);
    const mine = !!attacker && attacker.isPlayer, b = victim.body;
    // El escudo se ve encajar el golpe (onda en la envoltura) y estalla al agotarse.
    if (broke) this.fx.shieldBreak(victim);
    else if (absorbed > 0) this.fx.shieldHit(victim, point);
    if (mine) {
      hud.hitmarker(head, dead, absorbed > 0, broke);
      if (point) this.fx.damageNumber(point, amount, head, hadShield);
      if (!victim.isPlayer) hud.enemy(victim); // barras del rival sobre su cabeza unos segundos
    }
    if (victim.isPlayer) {
      let angle = null;
      if (attacker) {
        const dx = attacker.body.x - b.x, dz = attacker.body.z - b.z, y = victim.yaw;
        angle = Math.atan2(dx * Math.cos(y) - dz * Math.sin(y), -dx * Math.sin(y) - dz * Math.cos(y));
      }
      hud.hurt(amount, angle, absorbed, broke, toHealth);
      this.player.addShake(Math.min(0.5, amount * 0.02));
      if (!attacker) sfx.zoneBurn();
      else if (toHealth > 0) sfx.hurt();
      if (broke) sfx.shieldDown();
      else if (absorbed > 0 && attacker) sfx.shieldHit();
    } else {
      victim.onDamaged(attacker, toHealth <= 0);
      // El impacto suena donde ocurre: fuerte de cerca, apagado y con retardo de lejos.
      // El escudo chasquea; el blindaje suena a metal solo si el golpe llegó al cuerpo.
      const vol = mine ? 1 : 0.6;
      if (point && toHealth > 0) sfx.hitAt(head, point.x, point.y, point.z, vol);
      if (broke) sfx.shieldDownAt(b.x, b.y + b.h * 0.5, b.z, vol);
      else if (absorbed > 0 && point) sfx.shieldHitAt(point.x, point.y, point.z, vol);
    }
    if (dead) this.kill(victim, attacker);
  }

  kill(victim, attacker) {
    victim.alive = false;
    victim.health = 0;
    victim.die();
    const b = victim.body;
    if (victim.npc) {
      // Una máquina sin bando no es una baja: ni puntúa, ni cambia el recuento,
      // ni puede decidir la partida. Solo se anuncia si la destruye el jugador.
      if (attacker && attacker.isPlayer) hud.feed(`<b>${attacker.name}</b> destruyó ${victim.feedName}`, true);
      victim.dropLoot(this.items);
      sfx.npcDestroyAt(b.x, b.y + b.h * 0.5, b.z, attacker && attacker.isPlayer ? 1 : 0.8);
      const pb = this.player.body, near = Math.hypot(pb.x - b.x, pb.z - b.z);
      if (near < 12) this.player.addShake(0.35 * (1 - near / 12));
      return;
    }
    if (attacker) {
      if (!attacker.npc) attacker.kills++;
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
    this.setInventoryOpen(false);
    this.win = win;
    this.rank = rank;
    applyMusic(); // la música calla para que se oiga el desenlace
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

  // Libera lo que es de esta partida. Lo compartido (modelos y texturas de
  // `Assets`, formas y materiales en caché: ver `keep` en util.js) se queda en
  // la GPU: la partida siguiente lo usa tal cual, sin volver a subirlo ni a
  // compilar sus programas.
  dispose() {
    this.fx.clear();
    this.weather.dispose();
    const geometries = new Set(), materials = new Set(), textures = new Set();
    this.scene.traverse((o) => {
      if (o.isInstancedMesh) o.dispose();
      if (o.geometry && !isShared(o.geometry)) geometries.add(o.geometry);
      if (o.material) {
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of mats) {
          if (!isShared(m)) materials.add(m);
          for (const value of Object.values(m)) if (value?.isTexture && !isShared(value)) textures.add(value);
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
let inventoryUnlockPending = false;
async function lockPointer() {
  if (NO_LOCK || input.locked || pointerLockPending || game?.inventoryOpen || game?.over || state !== 'playing') return;
  pointerLockPending = true;
  try {
    await requestGamePointerLock(canvas);
  } catch {
    if (!game?.inventoryOpen) pause(); // Nunca deja avanzar la partida sin control.
  } finally {
    pointerLockPending = false;
  }
}

// Música según el estado: la del menú, la de la partida (que pasa a la intensa
// al final) y silencio en la pantalla de resultado. Obedece al ajuste «Música».
function applyMusic() {
  let track = null;
  if (settings.music) {
    if (state === 'menu') track = 'menu';
    else if (game && !game.over && state !== 'ended') track = matchTrack(game.zone.phase, game.aliveCount);
  }
  sfx.music(track);
}

function startMatch(mode) {
  lastMode = mode;
  sfx.init();
  sfx.stopLoops();
  sfx.stopOneShots(); // ni la fanfarria ni la alarma de la partida anterior
  sfx.gameAudio(true);
  if (game) game.dispose();
  input.setGameplayBlocked(false);
  document.body.classList.remove('inventory-open');
  inventoryUnlockPending = false;
  game = new Game(mode);
  // La primera vez las muestras aún se están decodificando.
  const started = game;
  sfx.decoding?.then(() => { if (game === started && started.time < 4) sfx.start(); });
  window.__game = game;
  show('menu', false); show('end', false); show('pause', false);
  input.clear();
  input.enabled = true;
  state = 'playing';
  applyMusic();
  lockPointer();
}

function pause() {
  if (state !== 'playing') return;
  state = 'paused';
  game?.setInventoryOpen(false);
  sfx.gameAudio(false); // calla el mundo entero, colas largas incluidas; la música y los clics siguen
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
  sfx.gameAudio(true);
  if (game) game.ambientT = 0;
  lockPointer();
}

function toMenu() {
  state = 'menu';
  game?.setInventoryOpen(false);
  sfx.gameAudio(false);
  sfx.stopLoops();
  sfx.stopOneShots();
  sfx.ambience(null);
  applyMusic();
  input.enabled = false;
  hud.hide();
  show('pause', false); show('end', false); show('menu', true);
  if (document.pointerLockElement) document.exitPointerLock();
}

function showEnd(g) {
  state = 'ended';
  g.setInventoryOpen(false);
  input.enabled = false;
  input.clear();
  if (document.pointerLockElement) document.exitPointerLock();
  const t = $('endtitle');
  t.textContent = g.win ? 'VICTORIA' : 'ELIMINADO';
  t.className = g.win ? 'win' : 'lose';
  $('endsub').textContent = g.win
    ? `Último androide en pie · ${g.player.kills} bajas`
    : `Puesto n.º ${g.rank} de ${g.bots.length + 1} · ${g.player.kills} bajas`;
  show('end', true);
}

// --- Menú: modos, ajustes y carga ---
const modeButtons = [...document.querySelectorAll('.mode')];
modeButtons.forEach((b) => b.addEventListener('click', () => startMatch(b.dataset.mode)));
document.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => sfx.ui()));

const optMusic = $('opt-music'), optFx = $('opt-fx');
function showSettings() {
  optMusic.textContent = `Música: ${settings.music ? 'sí' : 'no'}`;
  optMusic.setAttribute('aria-pressed', String(settings.music));
  optFx.textContent = `Gráficos: ${settings.fx ? 'altos' : 'básicos'}`;
  optFx.setAttribute('aria-pressed', String(settings.fx));
  for (const button of document.querySelectorAll('[data-difficulty]')) {
    button.setAttribute('aria-pressed', String(button.dataset.difficulty === settings.difficulty));
  }
  $('difficulty-description').textContent = getDifficulty(settings.difficulty).description;
}
optMusic.addEventListener('click', () => {
  settings.music = !settings.music;
  sfx.init();
  applyMusic();
  showSettings(); saveSettings();
});
optFx.addEventListener('click', () => { settings.fx = !settings.fx; showSettings(); saveSettings(); });
for (const button of document.querySelectorAll('[data-difficulty]')) {
  button.addEventListener('click', () => { settings.difficulty = getDifficulty(button.dataset.difficulty).id; showSettings(); saveSettings(); });
}

// Mezcla por categorías, disponible desde la portada y la pausa.
let soundReturnFocus = null;
const soundMenu = $('sound-menu');
const soundSliders = new Map();
for (const channel of SOUND_CHANNELS) {
  const row = document.createElement('label');
  row.className = 'sound-row';
  row.htmlFor = `sound-${channel.id}`;
  row.innerHTML = `<span>${channel.label}</span><output></output><input id="sound-${channel.id}" type="range" min="0" max="100" step="1">`;
  const slider = row.querySelector('input'), output = row.querySelector('output');
  slider.addEventListener('input', () => {
    settings.sound[channel.id] = Number(slider.value) / 100;
    if (channel.id === 'master') settings.volume = Number(slider.value);
    if (channel.id === 'music' && Number(slider.value) > 0) settings.music = true;
    sfx.setMix(settings.sound);
    output.value = `${slider.value}%`;
    applyMusic(); showSettings(); saveSettings();
  });
  soundSliders.set(channel.id, { slider, output });
  $('sound-sliders').append(row);
}
function refreshSoundSettings() {
  for (const [id, { slider, output }] of soundSliders) {
    slider.value = Math.round(settings.sound[id] * 100);
    output.value = `${slider.value}%`;
  }
}
function openSoundSettings() {
  soundReturnFocus = document.activeElement;
  refreshSoundSettings();
  soundMenu.classList.remove('hidden');
  $('sound-close').focus();
}
function closeSoundSettings() {
  soundMenu.classList.add('hidden');
  soundReturnFocus?.focus();
}
$('opt-sound').addEventListener('click', openSoundSettings);
$('pause-sound').addEventListener('click', openSoundSettings);
$('sound-close').addEventListener('click', closeSoundSettings);
$('sound-reset').addEventListener('click', () => {
  settings.sound = { ...SOUND_DEFAULTS }; settings.music = true; settings.volume = Math.round(settings.sound.master * 100);
  sfx.setMix(settings.sound); refreshSoundSettings(); showSettings(); applyMusic(); saveSettings();
});
soundMenu.addEventListener('keydown', (event) => {
  if (event.code !== 'Tab') return;
  const focusable = [...soundMenu.querySelectorAll('button, input')];
  const first = focusable[0], last = focusable[focusable.length - 1];
  if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
  else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
});
showSettings();

// El navegador puede no dejar sonar nada hasta el primer gesto: la música del
// menú se pide y se va cargando ya, y si hace falta arranca con el primer clic o tecla.
applyMusic();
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
    if (settings.music) sfx.preloadMusic('game', 'final'); // listas antes de la primera partida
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
canvas.addEventListener('click', () => { if (state === 'playing' && !game?.inventoryOpen && !input.locked) lockPointer(); });

document.addEventListener('pointerlockchange', () => {
  input.setLocked(document.pointerLockElement === canvas);
  if (input.locked && game?.inventoryOpen) {
    inventoryUnlockPending = true;
    document.exitPointerLock();
    return;
  }
  if (!input.locked && inventoryUnlockPending) {
    inventoryUnlockPending = false;
    if (!game?.inventoryOpen && state === 'playing') lockPointer();
    return;
  }
  if (!input.locked && state === 'playing' && !game?.inventoryOpen && !NO_LOCK) pause();
});
document.addEventListener('pointerlockerror', () => {
  // Las versiones antiguas informan errores por evento, sin devolver Promise.
  if (!pointerLockPending && !input.locked && !game?.inventoryOpen && !NO_LOCK) pause();
});
addEventListener('keydown', (e) => {
  if (!soundMenu.classList.contains('hidden')) {
    if (e.code === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); closeSoundSettings(); }
    return;
  }
  if ((e.code === 'Tab' && state === 'playing') || (e.code === 'Escape' && game?.inventoryOpen)) {
    e.preventDefault(); e.stopImmediatePropagation();
    if (!e.repeat) game.setInventoryOpen(e.code === 'Tab' ? !game.inventoryOpen : false);
    return;
  }
  if (e.code === 'Escape' && NO_LOCK) { if (state === 'playing') pause(); else if (state === 'paused') resume(); }
}, { capture: true });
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
