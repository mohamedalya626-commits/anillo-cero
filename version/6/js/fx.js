// Efectos visuales: trazadoras, fogonazos, chispas, humo y polvo, marcas de
// impacto, explosiones, ondas, rayos, partículas de ambiente y números de daño.
import * as THREE from 'three';
import { PLAYERS } from './util.js';
import { ShellState } from './shield.js';

const SHELL_FAR2 = 260 * 260; // m²: más lejos la envoltura del escudo no se dibuja (salvo con la mira)
const SHELL_COLOR = 0x5ab8ff;
const MAX_CUBES = 420, MAX_TRACERS = 56, MAX_DECALS = 56, MAX_RINGS = 8, AMBIENT = 380;
const BOLTS = 3, BOLT_SEGMENTS = 40;
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3();
const _c = new THREE.Color(), _v = new THREE.Vector3(), _n = new THREE.Vector3(), _z = new THREE.Vector3(0, 0, 1);
const UP = new THREE.Vector3(0, 1, 0);

// Color del polvo que levanta cada superficie.
const DUST = { grass: 0x97a070, sand: 0xdcc18f, snow: 0xf3f7fb, concrete: 0xbcb6aa, wood: 0xa98765, metal: 0xc9b3ff };

// Partículas de ambiente por zona: color, tamaño (m), opacidad, velocidad
// vertical, deriva con el viento y densidad (fracción de partículas visibles).
const AIR = {
  snow: { color: [1, 1, 1], size: 0.085, alpha: 0, vy: -1.5, drift: 0.9, density: 0 },
  forest: { color: [1.3, 1.5, 0.7], size: 0.05, alpha: 0.75, vy: 0.1, drift: 0.3, density: 0.5 },
  meadow: { color: [1, 1, 0.9], size: 0.045, alpha: 0.55, vy: 0.07, drift: 0.5, density: 0.3 },
  desert: { color: [0.95, 0.82, 0.6], size: 0.06, alpha: 0.5, vy: 0.04, drift: 2.8, density: 0.7 },
  beach: { color: [1, 1, 1], size: 0.04, alpha: 0.4, vy: 0.05, drift: 1.1, density: 0.25 },
  compound: { color: [0.92, 0.9, 0.82], size: 0.035, alpha: 0.35, vy: 0.03, drift: 0.4, density: 0.25 },
  ocean: { color: [1, 1, 1], size: 0.04, alpha: 0.4, vy: 0.05, drift: 1.1, density: 0.25 },
  storm: { color: [3.2, 1.2, 0.4], size: 0.075, alpha: 0.95, vy: 1.7, drift: 3.4, density: 1 },
};
const AIR_KEYS = Object.keys(AIR);

const SPRITE_VERTEX = `attribute vec3 aColor; attribute float aSize; attribute float aAlpha;
  uniform float uScale; varying vec3 vColor; varying float vAlpha;
  void main() {
    vColor = aColor; vAlpha = aAlpha;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * uScale / max(0.1, -mv.z);
    gl_Position = projectionMatrix * mv;
  }`;
const spriteFragment = (soft) => `varying vec3 vColor; varying float vAlpha;
  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    float a = smoothstep(1.0, ${soft.toFixed(2)}, d) * vAlpha;
    if (a < 0.004) discard;
    gl_FragColor = vec4(vColor, a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

// Escudo ajustado al blindaje real. Cada segmento rígido se instancia entre
// los participantes: sus articulaciones conservan la pose y la energía queda
// a pocos centímetros de la superficie, también entre brazos y piernas.
const SHELL_VERTEX = `attribute vec4 aState; attribute vec4 aHit; attribute float aOffset; attribute vec3 shieldNormal;
  varying vec4 vState; varying vec4 vHit; varying vec3 vWorld; varying vec3 vN; varying vec3 vView; varying float vDepth;
  void main() {
    vState = aState; vHit = aHit;
    vec3 displaced = position + shieldNormal * aOffset;
    vec4 wp = modelMatrix * instanceMatrix * vec4(displaced, 1.0);
    vWorld = wp.xyz;
    vec3 s2 = vec3(dot(instanceMatrix[0].xyz, instanceMatrix[0].xyz), dot(instanceMatrix[1].xyz, instanceMatrix[1].xyz), dot(instanceMatrix[2].xyz, instanceMatrix[2].xyz));
    vN = mat3(modelMatrix) * mat3(instanceMatrix) * (shieldNormal / max(s2, vec3(1e-6)));
    vView = cameraPosition - wp.xyz;
    vec4 mv = viewMatrix * wp;
    vDepth = -mv.z;
    gl_Position = projectionMatrix * mv;
  }`;
const SHELL_FRAGMENT = `uniform float uTime; uniform vec3 uColor; uniform float uFogNear; uniform float uFogFar;
  varying vec4 vState; varying vec4 vHit; varying vec3 vWorld; varying vec3 vN; varying vec3 vView; varying float vDepth;
  void main() {
    float level = vState.x, pulse = vState.y;
    float fres = pow(1.0 - abs(dot(normalize(vN), normalize(vView))), 2.2);
    // El barrido y la onda usan coordenadas de mundo para cruzar articulaciones.
    float scan = 0.5 + 0.5 * sin(vWorld.y * 38.0 - uTime * 3.2 + vState.z);
    float a = level * (0.028 + 0.30 * fres + 0.025 * scan * scan);
    float radius = (1.0 - pulse) * 1.9;
    float ring = (1.0 - smoothstep(0.04, 0.20, abs(distance(vWorld, vHit.xyz) - radius))) * pulse * vHit.w;
    a += ring * 0.70 + pulse * (0.12 + 0.28 * fres);
    a *= vState.w * (1.0 - smoothstep(uFogNear, uFogFar, vDepth));
    if (a < 0.004) discard;
    gl_FragColor = vec4(uColor * (0.85 + 1.4 * fres + 2.2 * ring + 0.8 * pulse), min(a, 0.82));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

// Las caras del blindaje llevan normales planas. Al expandirlas literalmente
// se abrirían grietas en cada bisel: soldamos solo la dirección de extrusión
// en vértices coincidentes. El blindaje original no se modifica.
function shieldNormals(geometry) {
  const position = geometry.attributes.position, normal = geometry.attributes.normal;
  const joined = new Map(), keys = new Array(position.count);
  for (let i = 0; i < position.count; i++) {
    const key = `${Math.round(position.getX(i) * 1e5)},${Math.round(position.getY(i) * 1e5)},${Math.round(position.getZ(i) * 1e5)}`;
    keys[i] = key;
    let sum = joined.get(key);
    if (!sum) { sum = new THREE.Vector3(); joined.set(key, sum); }
    sum.x += normal.getX(i); sum.y += normal.getY(i); sum.z += normal.getZ(i);
  }
  for (const sum of joined.values()) sum.normalize();
  const attribute = new THREE.Float32BufferAttribute(new Float32Array(position.count * 3), 3);
  for (let i = 0; i < position.count; i++) {
    const direction = joined.get(keys[i]);
    attribute.setXYZ(i, direction.x, direction.y, direction.z);
  }
  return attribute;
}

// Nube de puntos con física sencilla. Aditiva para chispas y destellos;
// con mezcla normal para humo, polvo y partículas de ambiente.
class Sprites {
  constructor(scene, count, additive) {
    this.count = count;
    this.next = 0;
    this.active = 0;
    this.pos = new Float32Array(count * 3);
    this.col = new Float32Array(count * 3);
    this.size = new Float32Array(count);
    this.alpha = new Float32Array(count);
    this.vel = new Float32Array(count * 3);
    this.life = new Float32Array(count);
    this.max = new Float32Array(count);
    this.size0 = new Float32Array(count);
    this.alpha0 = new Float32Array(count);
    this.grow = new Float32Array(count);
    this.grav = new Float32Array(count);
    this.drag = new Float32Array(count);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aColor', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    this.material = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 600 } },
      vertexShader: SPRITE_VERTEX, fragmentShader: spriteFragment(additive ? 0.25 : 0.0),
      transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(geo, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 6 : 5;
    scene.add(this.points);
  }

  emit(x, y, z, vx, vy, vz, r, g, b, size, life, alpha = 1, grav = 0, grow = 0, drag = 0) {
    const i = this.next, j = i * 3;
    this.next = (this.next + 1) % this.count;
    this.pos[j] = x; this.pos[j + 1] = y; this.pos[j + 2] = z;
    this.vel[j] = vx; this.vel[j + 1] = vy; this.vel[j + 2] = vz;
    this.col[j] = r; this.col[j + 1] = g; this.col[j + 2] = b;
    this.size0[i] = size; this.alpha0[i] = alpha;
    this.life[i] = this.max[i] = life;
    this.grav[i] = grav; this.grow[i] = grow; this.drag[i] = drag;
    this.size[i] = size; this.alpha[i] = alpha;
    this.geometryDirty = true;
  }

  update(dt, ground) {
    let any = false;
    for (let i = 0; i < this.count; i++) {
      if (this.life[i] <= 0) continue;
      any = true;
      const j = i * 3;
      this.life[i] -= dt;
      if (this.life[i] <= 0) { this.alpha[i] = 0; this.size[i] = 0; continue; }
      const k = Math.max(0, 1 - this.drag[i] * dt);
      this.vel[j] *= k; this.vel[j + 2] *= k;
      this.vel[j + 1] = this.vel[j + 1] * k - this.grav[i] * dt;
      this.pos[j] += this.vel[j] * dt; this.pos[j + 1] += this.vel[j + 1] * dt; this.pos[j + 2] += this.vel[j + 2] * dt;
      if (this.grav[i] > 4) { // las chispas pesadas rebotan en el suelo
        const floor = ground(this.pos[j], this.pos[j + 2]) + 0.03;
        if (this.pos[j + 1] < floor) { this.pos[j + 1] = floor; this.vel[j + 1] *= -0.3; this.vel[j] *= 0.6; this.vel[j + 2] *= 0.6; }
      }
      const age = this.max[i] - this.life[i], t = this.life[i] / this.max[i];
      this.size[i] = this.size0[i] + this.grow[i] * age;
      this.alpha[i] = this.alpha0[i] * Math.min(1, t * 2.2);
    }
    if (any || this.geometryDirty) {
      const a = this.points.geometry.attributes;
      a.position.needsUpdate = a.aColor.needsUpdate = a.aSize.needsUpdate = a.aAlpha.needsUpdate = true;
      this.geometryDirty = false;
    }
  }
}

function decalTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d'), grad = g.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, 'rgba(8,6,6,0.95)');
  grad.addColorStop(0.35, 'rgba(20,16,14,0.7)');
  grad.addColorStop(0.7, 'rgba(40,34,30,0.25)');
  grad.addColorStop(1, 'rgba(40,34,30,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

export class FX {
  constructor(scene, camera, layer, world) {
    this.scene = scene;
    this.camera = camera;
    this.layer = layer;
    this.world = world;
    this.ground = (x, z) => (world && world.groundHeight ? world.groundHeight(x, z) : 0);
    this.time = 0;

    // Fragmentos sólidos (chatarra, esquirlas, casquillos)
    this.pMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial(), MAX_CUBES);
    this.pMesh.frustumCulled = false;
    this.pMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.parts = [];
    for (let i = 0; i < MAX_CUBES; i++) {
      this.parts.push({ life: 0, max: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, size: 0.05, grav: 12, spin: 0 });
      this.pMesh.setColorAt(i, _c.setHex(0xffffff));
      this.pMesh.setMatrixAt(i, _m.makeScale(0, 0, 0));
    }
    this.pNext = 0;
    scene.add(this.pMesh);

    this.glow = new Sprites(scene, 900, true);    // chispas, destellos, rayos
    this.smoke = new Sprites(scene, 520, false);  // humo y polvo
    this.air = new Sprites(scene, AMBIENT, false); // nieve, polen, arena, ascuas
    this.airKind = new Uint8Array(AMBIENT);
    this.airSeed = new Float32Array(AMBIENT);
    for (let i = 0; i < AMBIENT; i++) {
      this.airSeed[i] = Math.random() * 100;
      this.air.pos[i * 3] = (Math.random() - 0.5) * 36;
      this.air.pos[i * 3 + 1] = Math.random() * 16 - 3;
      this.air.pos[i * 3 + 2] = (Math.random() - 0.5) * 36;
      this.air.life[i] = 0; // la nube de ambiente se mueve aparte, sin caducar
    }
    this.airReady = false;

    // Trazadoras: su color supera el blanco para que el resplandor las recoja.
    const tGeo = new THREE.BoxGeometry(1, 1, 1);
    this.tracers = [];
    for (let i = 0; i < MAX_TRACERS; i++) {
      const m = new THREE.Mesh(tGeo, new THREE.MeshBasicMaterial({ color: 0xffe2a8, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
      m.visible = false;
      m.frustumCulled = false;
      scene.add(m);
      this.tracers.push({ mesh: m, life: 0, max: 0.07 });
    }
    this.tNext = 0;

    // Marcas de impacto
    const dGeo = new THREE.PlaneGeometry(1, 1), dTex = decalTexture();
    this.decals = [];
    for (let i = 0; i < MAX_DECALS; i++) {
      const m = new THREE.Mesh(dGeo, new THREE.MeshBasicMaterial({ map: dTex, transparent: true, opacity: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }));
      m.visible = false;
      scene.add(m);
      this.decals.push({ mesh: m, life: 0 });
    }
    this.dNext = 0;

    // Ondas expansivas a ras de suelo
    const rGeo = new THREE.RingGeometry(0.82, 1, 48);
    rGeo.rotateX(-Math.PI / 2);
    this.rings = [];
    for (let i = 0; i < MAX_RINGS; i++) {
      const m = new THREE.Mesh(rGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      m.visible = false;
      scene.add(m);
      this.rings.push({ mesh: m, life: 0, max: 1, r0: 0.2, r1: 3 });
    }
    this.rNext = 0;

    // Rayos: cadenas de segmentos finos e incandescentes; el resplandor hace el resto.
    this.boltMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }), BOLTS * BOLT_SEGMENTS);
    this.boltMesh.frustumCulled = false;
    this.boltMesh.renderOrder = 7;
    this.boltMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < BOLTS * BOLT_SEGMENTS; i++) {
      this.boltMesh.setMatrixAt(i, _m.makeScale(0, 0, 0));
      this.boltMesh.setColorAt(i, _c.setRGB(0, 0, 0));
    }
    this.bolts = [];
    for (let i = 0; i < BOLTS; i++) this.bolts.push({ life: 0, max: 0.3, count: 0 });
    this.boltNext = 0;
    scene.add(this.boltMesh);

    // Los lotes conformales se crean al ver el primer androide con escudo.
    // Un lote por segmento del rig, compartido por los cien participantes;
    // la copia de sus buffers se hace una vez por lote, nunca por personaje.
    const aState = new THREE.InstancedBufferAttribute(new Float32Array(PLAYERS * 4), 4).setUsage(THREE.DynamicDrawUsage);
    const aHit = new THREE.InstancedBufferAttribute(new Float32Array(PLAYERS * 4), 4).setUsage(THREE.DynamicDrawUsage);
    const aOffset = new THREE.InstancedBufferAttribute(new Float32Array(PLAYERS), 1).setUsage(THREE.DynamicDrawUsage);
    const material = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color(SHELL_COLOR) }, uFogNear: { value: 150 }, uFogFar: { value: 540 } },
      vertexShader: SHELL_VERTEX, fragmentShader: SHELL_FRAGMENT,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.FrontSide,
    });
    const phase = new Float32Array(PLAYERS);
    for (let i = 0; i < PLAYERS; i++) phase[i] = Math.random() * 6.28;
    this.shells = {
      meshes: [], material, aState, aHit, aOffset, phase, hits: new Float32Array(PLAYERS * 4),
      state: new ShellState(PLAYERS), on: new Uint8Array(PLAYERS), slot: new Int16Array(PLAYERS).fill(-1),
    };

    // Dos luces para fogonazos y explosiones (siempre en escena, apagadas).
    this.lights = [];
    for (let i = 0; i < 2; i++) {
      const light = new THREE.PointLight(0xffc27a, 0, 14, 2);
      scene.add(light);
      this.lights.push({ light, life: 0, max: 0.1, power: 0 });
    }
    this.lNext = 0;
    this.floaters = [];
  }

  // --- Piezas básicas ---------------------------------------------------------
  tracer(from, to, color) {
    const t = this.tracers[this.tNext];
    this.tNext = (this.tNext + 1) % MAX_TRACERS;
    const len = from.distanceTo(to);
    if (len < 0.5) return;
    t.mesh.position.copy(from).lerp(to, 0.5);
    t.mesh.lookAt(to);
    t.mesh.scale.set(0.04, 0.04, len);
    t.mesh.material.color.setHex(color).multiplyScalar(2.4);
    t.mesh.material.opacity = 0.9;
    t.mesh.visible = true;
    t.life = t.max = 0.08;
  }

  spawn(x, y, z, vx, vy, vz, color, size, life, grav = 12) {
    const i = this.pNext;
    this.pNext = (this.pNext + 1) % MAX_CUBES;
    const p = this.parts[i];
    p.x = x; p.y = y; p.z = z; p.vx = vx; p.vy = vy; p.vz = vz;
    p.size = size; p.life = p.max = life; p.grav = grav; p.spin = Math.random() * 6.28;
    this.pMesh.setColorAt(i, _c.setHex(color));
    this.pMesh.instanceColor.needsUpdate = true;
  }

  // Chispa o destello aditivo. El color puede superar 1 para que brille.
  spark(x, y, z, vx, vy, vz, color, size, life, grav = 10, boost = 2.2) {
    _c.setHex(color);
    this.glow.emit(x, y, z, vx, vy, vz, _c.r * boost, _c.g * boost, _c.b * boost, size, life, 1, grav, 0, 0.6);
  }

  // Bocanada de humo o polvo que crece y se disipa.
  puff(x, y, z, vx, vy, vz, color, size, life, alpha = 0.5, grow = 0.8) {
    _c.setHex(color);
    this.smoke.emit(x, y, z, vx, vy, vz, _c.r, _c.g, _c.b, size, life, alpha, -0.25, grow, 1.6);
  }

  flashLight(x, y, z, color, power, life, distance = 14) {
    const l = this.lights[this.lNext];
    this.lNext = (this.lNext + 1) % this.lights.length;
    l.light.position.set(x, y, z);
    l.light.color.setHex(color);
    l.light.distance = distance;
    l.power = power; l.life = l.max = life;
  }

  ring(x, y, z, color, r1 = 3, life = 0.45, r0 = 0.3) {
    const r = this.rings[this.rNext];
    this.rNext = (this.rNext + 1) % MAX_RINGS;
    r.mesh.position.set(x, y + 0.08, z);
    r.mesh.material.color.setHex(color).multiplyScalar(1.8);
    r.mesh.visible = true;
    r.life = r.max = life; r.r0 = r0; r.r1 = r1;
  }

  decal(p, nx, ny, nz, size = 0.16) {
    const d = this.decals[this.dNext];
    this.dNext = (this.dNext + 1) % MAX_DECALS;
    _n.set(nx, ny, nz).normalize();
    d.mesh.position.set(p.x + _n.x * 0.012, p.y + _n.y * 0.012, p.z + _n.z * 0.012);
    d.mesh.quaternion.setFromUnitVectors(_z, _n);
    d.mesh.rotateZ(Math.random() * 6.28);
    d.mesh.scale.setScalar(size * (0.8 + Math.random() * 0.5));
    d.mesh.material.opacity = 0.9;
    d.mesh.visible = true;
    d.life = 14;
  }

  // --- Efectos compuestos -----------------------------------------------------
  // Esquirlas (se conserva para las placas de construcción).
  impact(p, nx, ny, nz, color, n = 6) {
    for (let i = 0; i < n; i++) {
      const s = 1.5 + Math.random() * 3.5;
      this.spawn(p.x, p.y, p.z,
        (nx + (Math.random() - 0.5) * 1.4) * s, (ny + (Math.random() - 0.3) * 1.4) * s, (nz + (Math.random() - 0.5) * 1.4) * s,
        color, 0.04 + Math.random() * 0.05, 0.25 + Math.random() * 0.3);
    }
  }

  // Bala contra el mundo: 'dirt' levanta tierra; 'metal' saca chispas; 'energy' chisporrotea.
  hitWorld(p, nx, ny, nz, kind) {
    if (kind === 'dirt') {
      for (let i = 0; i < 3; i++) this.puff(p.x, p.y + 0.05, p.z, nx * 0.6 + (Math.random() - 0.5), 0.8 + Math.random(), nz * 0.6 + (Math.random() - 0.5), 0x9c8466, 0.22, 0.5 + Math.random() * 0.3, 0.5, 1.1);
      this.impact(p, nx, ny, nz, 0x7a6850, 3);
      this.decal(p, nx, ny, nz, 0.2);
      return;
    }
    const color = kind === 'energy' ? 0xb48cff : 0xffd9a0;
    for (let i = 0; i < 6; i++) {
      const s = 2.5 + Math.random() * 5;
      this.spark(p.x, p.y, p.z, (nx + (Math.random() - 0.5) * 1.5) * s, (ny + (Math.random() - 0.2) * 1.5) * s, (nz + (Math.random() - 0.5) * 1.5) * s, color, 0.07, 0.18 + Math.random() * 0.25, 14);
    }
    this.spark(p.x + nx * 0.05, p.y + ny * 0.05, p.z + nz * 0.05, 0, 0, 0, color, 0.5, 0.06, 0, 2.6);
    if (kind === 'energy') return;
    this.puff(p.x, p.y, p.z, nx * 0.5, 0.4, nz * 0.5, 0xb0aaa0, 0.16, 0.45, 0.35, 0.9);
    this.decal(p, nx, ny, nz, 0.15);
  }

  // Bala contra un androide. Con escudo: destello azul plano y unas motas que
  // resbalan por la envoltura; sin él, las chispas naranjas del blindaje.
  hitRobot(p, dx, dy, dz, shielded) {
    if (shielded) {
      for (let i = 0; i < 3; i++) {
        const s = 1 + Math.random() * 2;
        this.spark(p.x, p.y, p.z, (-dx + (Math.random() - 0.5) * 2) * s, (Math.random() - 0.3) * 2 * s, (-dz + (Math.random() - 0.5) * 2) * s, 0x7fd4ff, 0.05, 0.14 + Math.random() * 0.12, 0);
      }
      this.spark(p.x - dx * 0.3, p.y - dy * 0.3, p.z - dz * 0.3, 0, 0, 0, 0x7fd4ff, 0.8, 0.08, 0, 2.2);
      return;
    }
    const color = 0xffc46a;
    for (let i = 0; i < 7; i++) {
      const s = 2 + Math.random() * 5;
      this.spark(p.x, p.y, p.z, (-dx + (Math.random() - 0.5) * 1.6) * s, (0.5 + (Math.random() - 0.3) * 1.6) * s, (-dz + (Math.random() - 0.5) * 1.6) * s, color, 0.065, 0.2 + Math.random() * 0.25, 12);
    }
    this.spark(p.x, p.y, p.z, 0, 0, 0, color, 0.6, 0.07, 0, 2.4);
  }

  // --- Escudos ----------------------------------------------------------------
  // El escudo de `actor` encaja un golpe: onda desde `point` (o destello de toda
  // la envoltura si el daño no viene de una bala, como el de la tormenta).
  shieldHit(actor, point) {
    const i = actor.shellId, sh = this.shells;
    if (!(i >= 0 && i < sh.state.count)) return;
    sh.state.hit(i);
    const h = sh.hits, j = i * 4;
    if (point) {
      h[j] = point.x; h[j + 1] = point.y; h[j + 2] = point.z; h[j + 3] = 1;
    } else h[j] = h[j + 1] = h[j + 2] = h[j + 3] = 0;
  }

  // Destello de toda la envoltura (al recargar con una célula).
  shieldPulse(actor) { this.shieldHit(actor, null); }

  // El escudo se agota: la energía se separa del blindaje y se apaga; saltan esquirlas y
  // chispas azules y una onda recorre el suelo.
  shieldBreak(actor) {
    const i = actor.shellId, sh = this.shells, b = actor.body;
    if (i >= 0 && i < sh.state.count) sh.state.shatter(i);
    const x = b.x, y = b.y + b.h * 0.5, z = b.z;
    if (this.camera.position.distanceToSquared(_v.set(x, y, z)) > SHELL_FAR2) return; // demasiado lejos para gastar partículas
    this.spark(x, y, z, 0, 0, 0, 0xbfe9ff, 2.6, 0.12, 0, 2.6);
    for (let k = 0; k < 20; k++) {
      const a = Math.random() * 6.28, e = Math.random() * 2.4 - 1.2, s = 3 + Math.random() * 5, c = Math.cos(e);
      const ox = Math.cos(a) * c, oy = Math.sin(e), oz = Math.sin(a) * c;
      this.spark(x + ox * 0.5, y + oy * 0.8, z + oz * 0.5, ox * s, oy * s + 1, oz * s, 0x7fd4ff, 0.075, 0.3 + Math.random() * 0.35, 7);
    }
    for (let k = 0; k < 12; k++) {
      const a = Math.random() * 6.28, e = Math.random() * 2 - 0.8, s = 2.5 + Math.random() * 4, c = Math.cos(e);
      this.spawn(x + Math.cos(a) * c * 0.55, y + Math.sin(e) * 0.85, z + Math.sin(a) * c * 0.55,
        Math.cos(a) * c * s, Math.sin(e) * s + 1.5, Math.sin(a) * c * s, 0x9fe0ff, 0.05 + Math.random() * 0.06, 0.45 + Math.random() * 0.4, 11);
    }
    this.ring(x, this.ground(x, z), z, SHELL_COLOR, 2.8, 0.4, 0.5);
    this.flashLight(x, y, z, SHELL_COLOR, 7, 0.14, 9);
  }

  // Las formas se toman solo de las piezas opacas registradas por Character.
  // Cada lote posee sus buffers: Three elimina los atributos al disponer una
  // geometría sin contar referencias de otras geometrías. La copia evita que
  // retirar el escudo invalide una armadura conservada entre partidas.
  ensureShieldMeshes(character) {
    const sh = this.shells;
    if (sh.meshes.length || !character.shieldParts?.length) return;
    for (const source of character.shieldParts) {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', source.geometry.attributes.position.clone());
      geometry.setAttribute('normal', source.geometry.attributes.normal.clone());
      geometry.setAttribute('shieldNormal', shieldNormals(source.geometry));
      geometry.setAttribute('aState', sh.aState);
      geometry.setAttribute('aHit', sh.aHit);
      geometry.setAttribute('aOffset', sh.aOffset);
      const mesh = new THREE.InstancedMesh(geometry, sh.material, sh.state.count);
      mesh.name = 'android-shield-segment';
      mesh.frustumCulled = false; // se filtra por actor antes de rellenar las matrices
      mesh.renderOrder = 4;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.count = 0;
      sh.meshes.push(mesh);
      this.scene.add(mesh);
    }
  }

  // Solo actualiza matrices de androides visibles. Sin escudo, fuera de plano
  // o demasiado lejos no se envía geometría, salvo al observarlos con la mira.
  updateShields(actors, dt, scoped) {
    const sh = this.shells, st = sh.state, A = sh.aState.array, fog = this.scene.fog;
    const u = sh.material.uniforms;
    u.uTime.value = this.time;
    if (fog) { u.uFogNear.value = fog.near; u.uFogFar.value = fog.far; }
    const n = Math.min(actors.length, st.count);
    let visible = 0;
    sh.on.fill(0); sh.slot.fill(-1);
    for (let i = 0; i < n; i++) {
      const a = actors[i], ch = a.char;
      a.shellId = i;
      st.step(i, a.alive ? a.shield : 0, dt);
      const level = st.shown(i);
      let vis = a.alive && level > 0.002 && ch?.root.visible !== false && !!ch?.shieldParts?.length;
      if (vis) vis = a.isPlayer ? a.camDist > 1 : a.inView !== false && (scoped || !(a.camD2 > SHELL_FAR2));
      if (!vis) continue;
      this.ensureShieldMeshes(ch);
      // Compactar evita ejecutar el shader de todos los ausentes a escala cero.
      const slot = visible++;
      sh.on[i] = 1; sh.slot[i] = slot;
      // Animación ya resuelta por Character: cabeza, torso y cada miembro.
      ch.root.updateWorldMatrix(true, true);
      for (let part = 0; part < sh.meshes.length; part++) {
        sh.meshes[part].setMatrixAt(slot, ch.shieldParts[part].matrixWorld);
      }
      const j = slot * 4, h = i * 4, H = sh.hits, hit = sh.aHit.array;
      A[j] = level; A[j + 1] = st.pulse[i]; A[j + 2] = sh.phase[i];
      A[j + 3] = st.fade(i) * (a.isPlayer ? (a.ads ? 0.22 : 0.48) : 1);
      hit[j] = H[h]; hit[j + 1] = H[h + 1]; hit[j + 2] = H[h + 2]; hit[j + 3] = H[h + 3];
      sh.aOffset.array[slot] = st.offset(i);
    }
    for (const mesh of sh.meshes) {
      mesh.visible = visible > 0; mesh.count = visible;
      if (visible) mesh.instanceMatrix.needsUpdate = true;
    }
    if (visible) { sh.aState.needsUpdate = true; sh.aHit.needsUpdate = true; sh.aOffset.needsUpdate = true; }
  }

  // Punto del mundo en coordenadas de pantalla (-1 a 1; z > 1: detrás de la cámara).
  toScreen(x, y, z) { return _v.set(x, y, z).project(this.camera); }

  // Fogonazo en la boca del arma.
  muzzle(pos, dir, kind) {
    const big = kind === 'shotgun' || kind === 'sniper' ? 1.6 : kind === 'smg' ? 0.8 : 1;
    this.spark(pos.x + dir.x * 0.12, pos.y + dir.y * 0.12, pos.z + dir.z * 0.12, 0, 0, 0, 0xffd08a, 0.75 * big, 0.05, 0, 3);
    for (let i = 0; i < 3 + Math.round(big * 2); i++) {
      const s = 9 + Math.random() * 12;
      this.spark(pos.x, pos.y, pos.z, (dir.x + (Math.random() - 0.5) * 0.35) * s, (dir.y + (Math.random() - 0.5) * 0.35) * s, (dir.z + (Math.random() - 0.5) * 0.35) * s, 0xffc070, 0.05, 0.06 + Math.random() * 0.07, 0);
    }
    this.puff(pos.x + dir.x * 0.2, pos.y + dir.y * 0.2, pos.z + dir.z * 0.2, dir.x * 1.2, 0.35, dir.z * 1.2, 0xd8d2c8, 0.14 * big, 0.5, 0.22 * big, 0.9);
    this.flashLight(pos.x + dir.x * 0.4, pos.y + dir.y * 0.4, pos.z + dir.z * 0.4, 0xffc27a, 5 * big, 0.06, 10);
  }

  // Casquillo que salta a un lado.
  casing(pos, dir, kind) {
    _n.crossVectors(dir, UP).normalize();
    const color = kind === 'shotgun' ? 0xd0503a : 0xd8a84a;
    this.spawn(pos.x - dir.x * 0.45, pos.y - dir.y * 0.45 + 0.02, pos.z - dir.z * 0.45,
      _n.x * (1.6 + Math.random()), 2.2 + Math.random() * 1.2, _n.z * (1.6 + Math.random()), color, kind === 'shotgun' ? 0.05 : 0.035, 1.3, 14);
  }

  // Androide destruido: destello, chispas, humo, chatarra y onda en el suelo.
  explosion(x, y, z, color) {
    this.spark(x, y, z, 0, 0, 0, 0xffe0b0, 3.6, 0.14, 0, 3);
    this.spark(x, y, z, 0, 0, 0, color, 2.2, 0.22, 0, 2.2);
    for (let i = 0; i < 28; i++) {
      const a = Math.random() * 6.28, e = Math.random() * 1.5 - 0.3, s = 4 + Math.random() * 9;
      this.spark(x, y, z, Math.cos(a) * Math.cos(e) * s, Math.sin(e) * s + 2.5, Math.sin(a) * Math.cos(e) * s, i % 3 ? 0xffc070 : color, 0.09, 0.4 + Math.random() * 0.6, 13);
    }
    for (let i = 0; i < 9; i++) {
      const a = Math.random() * 6.28, s = 0.6 + Math.random() * 1.4;
      this.puff(x + Math.cos(a) * 0.3, y + Math.random() * 0.5, z + Math.sin(a) * 0.3, Math.cos(a) * s, 1 + Math.random() * 1.6, Math.sin(a) * s, i % 2 ? 0x3a3640 : 0x6a6470, 0.5, 1 + Math.random() * 0.8, 0.6, 1.5);
    }
    this.burst(x, y, z, color, 16, 7, 0.12);
    this.burst(x, y, z, 0x35303f, 12, 5, 0.16);
    this.ring(x, this.ground(x, z), z, color, 4.5, 0.5);
    this.flashLight(x, y, z, 0xffb060, 26, 0.22, 22);
  }

  burst(x, y, z, color, n = 26, speed = 6, size = 0.12) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.28, e = Math.random() * 1.4 - 0.3, s = speed * (0.35 + Math.random() * 0.65);
      this.spawn(x, y, z, Math.cos(a) * Math.cos(e) * s, Math.sin(e) * s + 2, Math.sin(a) * Math.cos(e) * s,
        color, size * (0.5 + Math.random()), 0.5 + Math.random() * 0.6);
    }
  }

  // Polvo de pisadas, aterrizajes y deslizamientos.
  dust(x, y, z, surface, n = 3, spread = 0.4) {
    const color = DUST[surface] ?? DUST.concrete;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.28, s = spread * (0.6 + Math.random() * 1.4);
      this.puff(x + Math.cos(a) * 0.2, y + 0.08, z + Math.sin(a) * 0.2, Math.cos(a) * s, 0.25 + Math.random() * 0.5, Math.sin(a) * s, color, 0.2 + Math.random() * 0.15, 0.5 + Math.random() * 0.4, 0.34, 0.9);
    }
  }

  // Motas luminosas que suben (curas, cápsulas, recogidas).
  sparkle(x, y, z, color, n = 12) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.28, r = 0.2 + Math.random() * 0.6;
      this.spark(x + Math.cos(a) * r, y + (Math.random() - 0.5) * 0.8, z + Math.sin(a) * r, Math.cos(a) * 0.4, 1 + Math.random() * 1.6, Math.sin(a) * 0.4, color, 0.08, 0.5 + Math.random() * 0.5, -0.5);
    }
  }

  // Placa recién construida: pulso de luz en el suelo.
  buildPulse(x, y, z) {
    this.ring(x, y, z, 0xb48cff, 2.6, 0.3, 0.6);
    this.sparkle(x, y + 1.2, z, 0xb48cff, 5);
  }

  // Rayo de la tormenta: tronco quebrado con ramas, destello en el suelo y luz.
  lightning(x, y, z) {
    const slot = this.boltNext, bolt = this.bolts[slot], base = slot * BOLT_SEGMENTS;
    this.boltNext = (slot + 1) % BOLTS;
    let n = 0;
    const segment = (ax, ay, az, bx, by, bz, width) => {
      if (n >= BOLT_SEGMENTS) return;
      _v.set(bx - ax, by - ay, bz - az);
      const length = _v.length() || 1;
      _q.setFromUnitVectors(_z, _v.divideScalar(length));
      _m.compose(_p.set((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2), _q, _s.set(width, width, length + width * 0.5));
      this.boltMesh.setMatrixAt(base + n++, _m);
    };
    const top = y + 105, steps = 20;
    const sx = x + (Math.random() - 0.5) * 34, sz = z + (Math.random() - 0.5) * 34;
    let px = sx, py = top, pz = sz;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps, wander = 8 * (1 - t);
      const nx = sx + (x - sx) * t + (Math.random() - 0.5) * wander, ny = top + (y - top) * t;
      const nz = sz + (z - sz) * t + (Math.random() - 0.5) * wander;
      segment(px, py, pz, nx, ny, nz, 0.46);
      if (i > 2 && i < steps - 2 && Math.random() < 0.3) { // rama que se abre y muere pronto
        let bx = nx, by = ny, bz = nz;
        const ax = (Math.random() - 0.5) * 9, az = (Math.random() - 0.5) * 9;
        for (let k = 0; k < 3; k++) {
          const cx = bx + ax + (Math.random() - 0.5) * 3, cy = by - 4 - Math.random() * 5, cz = bz + az + (Math.random() - 0.5) * 3;
          segment(bx, by, bz, cx, cy, cz, 0.22 - k * 0.05);
          bx = cx; by = cy; bz = cz;
        }
      }
      px = nx; py = ny; pz = nz;
    }
    for (let i = n; i < BOLT_SEGMENTS; i++) this.boltMesh.setMatrixAt(base + i, _m.makeScale(0, 0, 0));
    bolt.count = n;
    bolt.life = bolt.max = 0.34;
    this.boltMesh.instanceMatrix.needsUpdate = true;

    this.spark(x, y + 1.2, z, 0, 0, 0, 0xffe6c8, 4.5, 0.2, 0, 3);
    for (let i = 0; i < 10; i++) {
      const a = Math.random() * 6.28, s = 4 + Math.random() * 8;
      this.spark(x, y + 0.5, z, Math.cos(a) * s, 3 + Math.random() * 6, Math.sin(a) * s, 0xffb070, 0.12, 0.5 + Math.random() * 0.5, 13);
    }
    this.ring(x, y, z, 0xff8a4a, 7, 0.5);
    // Luz alta y contenida: ilumina el entorno sin quemar las caras planas cercanas.
    this.flashLight(x, y + 36, z, 0xffc9a0, 1500, 0.22, 150);
  }

  // Reflejo en la mira de un francotirador que apunta.
  // Crece con la distancia para que el aviso se vea igual desde lejos.
  glint(x, y, z) {
    const far = this.camera.position.distanceTo(_v.set(x, y, z));
    this.spark(x, y, z, 0, 0, 0, 0xff5a5a, Math.max(0.5, far * 0.024), 0.12, 0, 3.2);
  }

  damageNumber(pos, amount, head, shield) {
    const el = document.createElement('div');
    el.className = 'floater' + (shield ? ' shield' : '') + (head ? ' head' : ''); // azul si lo encajó el escudo
    el.textContent = Math.max(1, Math.round(amount));
    this.layer.appendChild(el);
    this.floaters.push({ el, x: pos.x + (Math.random() - 0.5) * 0.4, y: pos.y + 0.3, z: pos.z + (Math.random() - 0.5) * 0.4, life: 0.8 });
    if (this.floaters.length > 24) this.floaters.shift().el.remove();
  }

  // Partículas de ambiente alrededor de la cámara: nieve, polen, arena o ascuas.
  updateAir(dt, kind, storm) {
    const air = this.air, cam = this.camera.position, key = storm > 0.5 ? 'storm' : (AIR[kind] ? kind : 'meadow');
    const want = AIR_KEYS.indexOf(key), half = 18, t = this.time;
    for (let i = 0; i < AMBIENT; i++) {
      const j = i * 3;
      let fresh = !this.airReady;
      if (!fresh && this.airKind[i] !== want && Math.random() < dt * 0.9) fresh = true; // relevo gradual al cambiar de zona
      const cfg = AIR[AIR_KEYS[this.airKind[i]]], seed = this.airSeed[i];
      air.pos[j] += (cfg.drift * (0.6 + 0.4 * Math.sin(seed)) + Math.sin(t * 0.7 + seed) * 0.35) * dt;
      air.pos[j + 1] += (cfg.vy + Math.sin(t * 1.3 + seed * 2.1) * 0.12) * dt;
      air.pos[j + 2] += (cfg.drift * 0.35 + Math.cos(t * 0.6 + seed) * 0.35) * dt;
      // La nube envuelve a la cámara: lo que sale por un lado reaparece por el otro.
      for (let a = 0; a < 3; a++) {
        const c = a === 0 ? cam.x : a === 1 ? cam.y + 4 : cam.z, h = a === 1 ? 9 : half;
        const d = air.pos[j + a] - c;
        if (d > h) { air.pos[j + a] -= h * 2; fresh = true; }
        else if (d < -h) { air.pos[j + a] += h * 2; fresh = true; }
      }
      if (fresh) {
        this.airKind[i] = want;
        const n = AIR[key], on = (seed % 1) < n.density;
        air.col[j] = n.color[0]; air.col[j + 1] = n.color[1]; air.col[j + 2] = n.color[2];
        air.size[i] = on ? n.size * (0.7 + (seed % 0.6)) : 0;
        air.alpha[i] = on ? n.alpha : 0;
      }
    }
    this.airReady = true;
    const a = air.points.geometry.attributes;
    a.position.needsUpdate = a.aColor.needsUpdate = a.aSize.needsUpdate = a.aAlpha.needsUpdate = true;
  }

  update(dt, env) {
    this.time += dt;
    // Tamaño de los puntos en píxeles para un metro a un metro de distancia.
    const scale = (innerHeight * Math.min(devicePixelRatio, 1.5)) / (2 * Math.tan(this.camera.fov * Math.PI / 360));
    this.glow.material.uniforms.uScale.value = scale;
    this.smoke.material.uniforms.uScale.value = scale;
    this.air.material.uniforms.uScale.value = scale;
    this.glow.update(dt, this.ground);
    this.smoke.update(dt, this.ground);
    this.updateAir(dt, env ? env.biome : 'meadow', env ? env.storm : 0);

    let any = false;
    for (let i = 0; i < MAX_CUBES; i++) {
      const p = this.parts[i];
      if (p.life <= 0) continue;
      any = true;
      p.life -= dt;
      if (p.life <= 0) { _m.makeScale(0, 0, 0); this.pMesh.setMatrixAt(i, _m); continue; }
      p.vy -= p.grav * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      const floor = this.ground(p.x, p.z) + 0.02;
      if (p.y < floor) { p.y = floor; p.vy *= -0.35; p.vx *= 0.6; p.vz *= 0.6; }
      const s = p.size * Math.min(1, (p.life / p.max) * 2);
      _q.setFromAxisAngle(UP, p.spin + p.life * 9);
      _m.compose(_p.set(p.x, p.y, p.z), _q, _s.set(s, s, s));
      this.pMesh.setMatrixAt(i, _m);
    }
    if (any) this.pMesh.instanceMatrix.needsUpdate = true;

    for (const t of this.tracers) {
      if (t.life <= 0) continue;
      t.life -= dt;
      t.mesh.material.opacity = Math.max(0, t.life / t.max) * 0.9;
      if (t.life <= 0) t.mesh.visible = false;
    }
    for (const d of this.decals) {
      if (d.life <= 0) continue;
      d.life -= dt;
      d.mesh.material.opacity = Math.min(0.9, d.life * 0.45);
      if (d.life <= 0) d.mesh.visible = false;
    }
    for (const r of this.rings) {
      if (r.life <= 0) continue;
      r.life -= dt;
      const t = 1 - Math.max(0, r.life) / r.max, radius = r.r0 + (r.r1 - r.r0) * (1 - (1 - t) * (1 - t));
      r.mesh.scale.set(radius, 1, radius);
      r.mesh.material.opacity = (1 - t) * 0.85;
      if (r.life <= 0) r.mesh.visible = false;
    }
    for (let b = 0; b < BOLTS; b++) {
      const bolt = this.bolts[b];
      if (bolt.life <= 0) continue;
      bolt.life -= dt;
      // El rayo parpadea un par de veces antes de apagarse.
      const t = Math.max(0, bolt.life / bolt.max), k = t * (0.5 + 0.5 * Math.abs(Math.sin(t * 15)));
      _c.setRGB(7 * k, 5.2 * k, 3.6 * k);
      for (let i = 0; i < bolt.count; i++) this.boltMesh.setColorAt(b * BOLT_SEGMENTS + i, _c);
      this.boltMesh.instanceColor.needsUpdate = true;
    }
    for (const l of this.lights) {
      if (l.life <= 0) { l.light.intensity = 0; continue; }
      l.life -= dt;
      l.light.intensity = l.power * Math.max(0, l.life / l.max);
    }

    const w = innerWidth, h = innerHeight;
    for (let i = this.floaters.length - 1; i >= 0; i--) {
      const f = this.floaters[i];
      f.life -= dt;
      if (f.life <= 0) { f.el.remove(); this.floaters.splice(i, 1); continue; }
      f.y += dt * 1.1;
      _v.set(f.x, f.y, f.z).project(this.camera);
      if (_v.z > 1) { f.el.style.opacity = 0; continue; }
      f.el.style.opacity = Math.min(1, f.life * 3);
      f.el.style.left = ((_v.x * 0.5 + 0.5) * w) + 'px';
      f.el.style.top = ((-_v.y * 0.5 + 0.5) * h) + 'px';
    }
  }

  clear() {
    for (const f of this.floaters) f.el.remove();
    this.floaters.length = 0;
  }
}
