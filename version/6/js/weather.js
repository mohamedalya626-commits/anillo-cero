// Lluvia y nieve local: dos dibujos instanciados, movimiento íntegro en la GPU.
// El mapa de alturas incluye cubiertas y edificios para que no llueva dentro.
import * as THREE from 'three';
import { clamp, damp, rng32 } from './util.js';

export const WEATHER_LIMITS = Object.freeze({ rain: 1600, snow: 1100, span: 64, height: 24 });
const MAP_SIZE = 25, MAP_STEP = 3, MAP_SPAN = MAP_SIZE * MAP_STEP;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// Fracciones de densidad (0..1). En la cumbre nieva; el desierto tiene llovizna.
// Al abandonar la capa baja durante el lanzamiento o en vuelo, las gotas se disipan.
export function precipitationAt(biome, storm = 0, altitude = 0) {
  storm = Number.isFinite(storm) ? clamp(storm, 0, 1) : 0;
  altitude = Number.isFinite(altitude) ? Math.max(0, altitude) : 0;
  const low = 1 - smooth(40, 120, altitude);
  if (biome === 'snow') return { rain: 0, snow: (0.76 + storm * 0.24) * low };
  const rain = { forest: 0.6, meadow: 0.48, compound: 0.42, desert: 0.16, beach: 0.34, ocean: 0.34 }[biome] ?? 0.42;
  return { rain: (rain + (1 - rain) * storm * 0.85) * low, snow: 0 };
}

const VERTEX = `
  attribute vec4 seed;
  uniform vec3 center;
  uniform float time, kind, amount, storm;
  varying vec2 vUv;
  varying vec3 vWorld;
  varying float vAlpha;
  void main() {
    vUv = uv;
    float snow = kind;
    float speed = mix(23.0 + storm * 8.0, 1.15 + seed.w * 1.0, snow);
    vec2 wind = mix(vec2(3.6, 1.3), vec2(0.85, 0.28), snow) * (1.0 + storm * 0.6);
    vec2 drift = vec2(sin(time * 0.7 + seed.w * 91.0), cos(time * 0.55 + seed.w * 53.0)) * snow * 0.55;
    vec2 xz = mod(seed.xz * 64.0 + wind * time + drift - center.xz + 32.0, 64.0) + center.xz - 32.0;
    float y = mod(seed.y * 24.0 - time * speed - center.y + 4.0, 24.0) + center.y - 4.0;
    vec3 base = vec3(xz.x, y, xz.y);
    float dist = length(base - center);
    vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    vec3 falling = normalize(vec3(-wind.x, speed, -wind.y));
    float width = mix(clamp(dist * 0.0018, 0.023, 0.065), 0.055 + seed.w * 0.075, snow);
    float streakLength = mix(0.65 + seed.w * 0.65 + storm * 0.3, width, snow);
    vec3 world = base + right * position.x * width + mix(falling, up, snow) * position.y * streakLength;
    vWorld = world;
    vAlpha = mix(0.38, 0.88, snow) * amount * (1.0 - smoothstep(20.0, 34.0, dist));
    gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
  }
`;

const FRAGMENT = `
  uniform sampler2D surface;
  uniform vec2 surfaceOrigin;
  uniform float kind;
  varying vec2 vUv;
  varying vec3 vWorld;
  varying float vAlpha;
  void main() {
    vec2 mapUv = (vWorld.xz - surfaceOrigin) / 75.0;
    float surfaceY = texture2D(surface, clamp(mapUv, vec2(0.0), vec2(1.0))).r;
    if (vWorld.y < surfaceY + 0.06) discard;
    float flake = 1.0 - smoothstep(0.13, 0.5, length(vUv - 0.5));
    float streak = (1.0 - smoothstep(0.06, 0.5, abs(vUv.x - 0.5))) * sin(vUv.y * 3.14159265);
    float alpha = mix(streak, flake, kind) * vAlpha;
    if (alpha < 0.01) discard;
    vec3 color = mix(vec3(0.38, 0.58, 0.72), vec3(0.82, 0.92, 1.0), kind);
    gl_FragColor = vec4(color, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

function makePrecipitation(scene, maximum, kind, common) {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([-.5, -.5, 0, .5, -.5, 0, -.5, .5, 0, .5, .5, 0], 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 1, 1], 2));
  geometry.setIndex([0, 1, 2, 2, 1, 3]);
  const random = rng32(kind ? 7135 : 5163), seeds = new Float32Array(maximum * 4);
  for (let n = 0; n < seeds.length; n++) seeds[n] = random();
  geometry.setAttribute('seed', new THREE.InstancedBufferAttribute(seeds, 4));
  geometry.instanceCount = 0;
  const material = new THREE.ShaderMaterial({
    uniforms: { ...common, kind: { value: kind }, amount: { value: 0 } },
    vertexShader: VERTEX, fragmentShader: FRAGMENT,
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = kind ? 'Nevada · copos' : 'Lluvia · gotas';
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.renderOrder = 2;
  scene.add(mesh);
  return mesh;
}

export class Weather {
  constructor(scene, camera, world) {
    this.camera = camera;
    this.world = world;
    this.rain = 0;
    this.snow = 0;
    this.time = 0;
    this.surfaceT = 0;
    this.mapX = Infinity;
    this.mapZ = Infinity;
    this.surfaceData = new Float32Array(MAP_SIZE * MAP_SIZE);
    this.surface = new THREE.DataTexture(this.surfaceData, MAP_SIZE, MAP_SIZE, THREE.RedFormat, THREE.FloatType);
    this.surface.minFilter = this.surface.magFilter = THREE.NearestFilter;
    this.surface.needsUpdate = true;
    this.uniforms = {
      center: { value: new THREE.Vector3() }, time: { value: 0 }, storm: { value: 0 },
      surface: { value: this.surface }, surfaceOrigin: { value: new THREE.Vector2() },
    };
    this.rainMesh = makePrecipitation(scene, WEATHER_LIMITS.rain, 0, this.uniforms);
    this.snowMesh = makePrecipitation(scene, WEATHER_LIMITS.snow, 1, this.uniforms);
  }

  updateSurface(x, z) {
    const ox = Math.floor(x / MAP_STEP) * MAP_STEP - MAP_SPAN / 2;
    const oz = Math.floor(z / MAP_STEP) * MAP_STEP - MAP_SPAN / 2;
    this.mapX = x; this.mapZ = z;
    this.uniforms.surfaceOrigin.value.set(ox, oz);
    const ground = this.world.groundHeight;
    for (let j = 0; j < MAP_SIZE; j++) for (let i = 0; i < MAP_SIZE; i++) {
      this.surfaceData[j * MAP_SIZE + i] = ground.call(this.world, ox + (i + .5) * MAP_STEP, oz + (j + .5) * MAP_STEP);
    }
    // Recorre solo las celdas cubiertas por cada estructura; no cada edificio
    // para cada gota. Incluye cubiertas construidas durante la propia partida.
    for (const box of this.world.boxes || []) {
      const i0 = Math.max(0, Math.floor((box.min.x - ox) / MAP_STEP)), i1 = Math.min(MAP_SIZE - 1, Math.floor((box.max.x - ox) / MAP_STEP));
      const j0 = Math.max(0, Math.floor((box.min.z - oz) / MAP_STEP)), j1 = Math.min(MAP_SIZE - 1, Math.floor((box.max.z - oz) / MAP_STEP));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const index = j * MAP_SIZE + i;
        this.surfaceData[index] = Math.max(this.surfaceData[index], box.max.y);
      }
    }
    this.surface.needsUpdate = true;
  }

  update(dt, { biome = 'meadow', storm = 0 } = {}) {
    if (!(dt > 0) || !Number.isFinite(dt)) return;
    dt = Math.min(dt, .1);
    const center = this.camera.position;
    const altitude = center.y - this.world.groundHeight(center.x, center.z);
    const target = precipitationAt(biome, storm, altitude);
    this.time += dt;
    this.rain = damp(this.rain, target.rain, 1.8, dt);
    this.snow = damp(this.snow, target.snow, 1.8, dt);
    this.uniforms.center.value.copy(center);
    this.uniforms.time.value = this.time;
    this.uniforms.storm.value = Number.isFinite(storm) ? clamp(storm, 0, 1) : 0;
    this.rainMesh.visible = this.rain > .01;
    this.snowMesh.visible = this.snow > .01;
    this.rainMesh.geometry.instanceCount = Math.floor(WEATHER_LIMITS.rain * this.rain);
    this.snowMesh.geometry.instanceCount = Math.floor(WEATHER_LIMITS.snow * this.snow);
    this.rainMesh.material.uniforms.amount.value = this.rain;
    this.snowMesh.material.uniforms.amount.value = this.snow;
    this.surfaceT -= dt;
    if ((this.rainMesh.visible || this.snowMesh.visible) &&
        (this.surfaceT <= 0 || Math.abs(center.x - this.mapX) > MAP_STEP || Math.abs(center.z - this.mapZ) > MAP_STEP)) {
      this.updateSurface(center.x, center.z);
      this.surfaceT = .3;
    }
  }

  // Las mallas se liberan con la escena; la textura está en un uniform, no en material.map.
  dispose() { this.surface.dispose(); }
}
