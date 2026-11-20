// Aguja Helio: la torre de la portada, con su horquilla oscura, antena anular
// y nervios de luz cian. El zócalo sigue siendo arquitectura jugable: vestíbulo,
// dos escaleras de rampa independientes y una terraza de cobertura a seis m.
import * as THREE from 'three';
import { heightAt } from './terrain.js';

export function addCitadel({ world, scene, block, wedge, inst, mark, pod, M }) {
  const x = 35, z = -83, y = heightAt(x, z);
  world.landmarks.push({ name: 'AGUJA HELIO', x, z, color: '#7be8dc' });
  mark(x - 18, z - 13, x + 18, z + 17);
  const B = (x0, y0, z0, x1, y1, z1, material, collide = true) =>
    block(x + x0, y + y0, z + z0, x + x1, y + y1, z + z1, material, collide);
  const W = (x0, z0, x1, z1, y0, rise, dir, material = M.dark) =>
    wedge(x + x0, z + z0, x + x1, z + z1, y + y0, rise, dir, material);

  // Vestíbulo atravesable, bajo la terraza. El suelo se sube como un escalón,
  // y las dos puertas opuestas permiten usar el interior como ruta de combate.
  B(-8, -0.35, -7, 8, 0.3, 10, M.dark);
  B(-8.4, 0.3, -7.4, -7.8, 5.65, 10.4, M.metal);
  B(7.8, 0.3, -7.4, 8.4, 5.65, 10.4, M.metal);
  for (const side of [-1, 1]) {
    const lo = side < 0 ? -7.8 : 3.5, hi = side < 0 ? -3.5 : 7.8;
    B(lo, 0.3, 9.8, hi, 5.65, 10.4, M.ivory);
    B(lo, 0.3, -7.4, hi, 5.65, -6.8, M.metal);
    // Capas de blindaje corroído y una junta luminosa sobre las puertas.
    B(lo, 3.6, 10.41, hi, 3.8, 10.47, M.teal, false);
    B(lo, 0.8, 10.42, hi, 1.4, 10.48, M.dark, false);
  }
  B(-3.5, 3.9, 9.8, 3.5, 5.65, 10.4, M.metal);
  B(-3.5, 3.9, -7.4, 3.5, 5.65, -6.8, M.metal);
  B(-3.4, 4.08, 10.42, 3.4, 4.2, 10.49, M.glow, false);
  B(-3.4, 4.08, -7.49, 3.4, 4.2, -7.42, M.glow, false);
  // Dos islas técnicas bajas ofrecen cobertura dentro sin cerrar el paso.
  B(-6.6, 0.3, -3.5, -4.3, 1.6, -0.5, M.dark);
  B(4.3, 0.3, 1.2, 6.6, 1.6, 4.2, M.dark);
  B(-6.3, 1.6, -3.2, -4.6, 1.68, -2.8, M.glow, false);
  B(4.6, 1.6, 1.5, 6.3, 1.68, 1.9, M.amber, false);
  B(-10, 5.65, -9, 10, 6, 14, M.dark);
  // El borde frontal tiene tramos derruidos: silueta erosionada, huecos de tiro.
  B(-10, 6, 13.7, -4, 7.05, 14, M.ivory);
  B(4.5, 6, 13.7, 10, 6.75, 14, M.ivory);
  B(-9.9, 6.9, 13.68, -4.2, 6.99, 13.72, M.teal, false);
  B(-10, 6, -9, -7.5, 7, -8.6, M.metal);
  B(6.8, 6, -9, 10, 6.7, -8.6, M.metal);

  // Dos recorridos de subida en U. Las plataformas no invaden la pendiente:
  // se entra por el sur, se gira en la meseta norte y se vuelve hacia el balcón.
  for (const side of [-1, 1]) {
    const outer0 = side < 0 ? -16 : 13, outer1 = side < 0 ? -13 : 16;
    const inner0 = side < 0 ? -12 : 9, inner1 = side < 0 ? -9 : 12;
    const landing0 = side < 0 ? -16 : 9, landing1 = side < 0 ? -9 : 16;
    W(outer0, 0, outer1, 14, 0, 3, 3);
    B(landing0, 2.65, -3, landing1, 3, 0, M.dark);
    W(inner0, 0, inner1, 12, 3, 3, 1);
    B(inner0, 5.65, 12, inner1, 6, 14, M.dark);
    // Columnas y antepechos en el borde exterior, fuera de los tres m útiles.
    const post = side * 16.25;
    B(post - 0.2, -0.2, -3, post + 0.2, 3.95, -2.6, M.metal);
    B(post - 0.2, -0.2, 0, post + 0.2, 3.95, 0.4, M.metal);
    B(post - 0.2, 3.7, -3, post + 0.2, 3.95, 0.4, M.metal);
    B(landing0, 3, -3.35, landing1, 3.85, -3, M.ivory);
    B(landing0 + 0.2, 3.65, -3.37, landing1 - 0.2, 3.75, -3.33, M.glow, false);
  }

  // Cuatro contrafuertes sólidos. Su plano inclinado y su colisión comparten
  // la misma cuña; nunca hay una caja invisible ocupando el aire a su lado.
  W(-13, -5, -3.1, -2, 6, 18, 0, M.metal);
  W(3.1, -5, 13, -2, 6, 18, 2, M.metal);
  W(-5.4, 4, -3.1, 12, 6, 15, 3, M.metal);
  W(3.1, 4, 5.4, 12, 6, 15, 3, M.metal);
  B(-12.5, 6, -5.6, -8.6, 6.8, -5.05, M.dark);
  B(8.6, 6, -5.6, 12.5, 6.8, -5.05, M.dark);

  // Dos hojas de metal forman la horquilla de la portada. El pequeño vacío
  // central y las coronaciones inclinadas hacen que no parezca un rascacielos.
  B(-3.1, 6, -2.25, -0.55, 33.5, 2.25, M.metal);
  B(0.55, 6, -2.25, 3.1, 35.5, 2.25, M.metal);
  B(-2.8, 33.5, -2, -0.55, 47.5, 2, M.metal);
  B(0.55, 35.5, -2, 2.8, 49.5, 2, M.metal);
  W(-2.8, -2, -0.55, 2, 47.5, 4, 2, M.metal);
  W(0.55, -2, 2.8, 2, 49.5, 4.5, 0, M.metal);
  // Costillas claras, placas sustituidas y remaches de gran escala.
  B(-3.2, 6, -2.35, -2.8, 32, -1.9, M.dark);
  B(2.8, 6, -2.35, 3.2, 34, -1.9, M.dark);
  B(-2.75, 34, 2.01, -2.4, 46.8, 2.13, M.ivory, false);
  B(2.4, 36, 2.01, 2.75, 48.9, 2.13, M.dark, false);
  for (let yy = 9; yy < 45; yy += 4.5) {
    const front = yy < 33 ? 2.27 : 2.02;
    B(-0.75, yy, front, -0.58, yy + 3.2, front + 0.08, M.glow, false);
    B(0.58, yy + 0.45, front, 0.75, yy + 3.7, front + 0.08, M.glow, false);
    B(-0.75, yy, -front - 0.08, -0.58, yy + 3.2, -front, M.teal, false);
    B(0.58, yy + 0.45, -front - 0.08, 0.75, yy + 3.7, -front, M.glow, false);
  }
  for (const yy of [14, 24, 30]) {
    B(-3.25, yy, 1.3, -3.1, yy + 0.32, 2.25, M.ivory, false);
    B(3.1, yy + 0.8, 1.3, 3.25, yy + 1.12, 2.25, M.teal, false);
  }

  // Antena anular: la gran firma cian del horizonte. Los nervios cardinales
  // sí son sólidos; los aros finos son emisores, como una antena de radio.
  const ringY = y + 36.5;
  const rim = new THREE.Mesh(new THREE.TorusGeometry(9.5, 0.48, 8, 64), M.metal);
  rim.position.set(x, ringY, z); rim.rotation.x = Math.PI / 2; rim.castShadow = true; scene.add(rim);
  const glowRing = new THREE.Mesh(new THREE.TorusGeometry(9.53, 0.16, 6, 64), M.glow);
  glowRing.position.set(x, ringY + 0.38, z); glowRing.rotation.x = Math.PI / 2; scene.add(glowRing);
  const innerRing = new THREE.Mesh(new THREE.TorusGeometry(8.45, 0.085, 5, 64), M.glow);
  innerRing.position.set(x, ringY - 0.12, z); innerRing.rotation.x = Math.PI / 2; scene.add(innerRing);
  B(-9.5, 36.15, -0.55, 9.5, 36.6, 0.55, M.dark);
  B(-0.55, 36.15, -9.5, 0.55, 36.6, 9.5, M.dark);
  B(-9.1, 36.6, -0.12, -3, 36.7, 0.12, M.glow, false);
  B(3, 36.6, -0.12, 9.1, 36.7, 0.12, M.glow, false);
  const vaneGeo = new THREE.BoxGeometry(0.55, 0.25, 1.4);
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4;
    inst(vaneGeo, i % 2 ? M.teal : M.ivory, x + Math.sin(a) * 9.5, ringY + 0.12, z + Math.cos(a) * 9.5, 1, 1, 1, 0, a);
  }

  // Aguja de señal, suspendida entre las dos hojas. Se ve desde el otro bioma.
  const mastGeo = new THREE.CylinderGeometry(0.055, 0.12, 1, 7);
  inst(mastGeo, M.ivory, x, y + 57.5, z, 1, 16, 1);
  const beacon = new THREE.Mesh(new THREE.IcosahedronGeometry(0.32, 1), M.glow);
  beacon.position.set(x, y + 65.5, z); scene.add(beacon);
  B(-0.7, 53.8, -0.7, 0.7, 54.2, 0.7, M.metal);

  pod(x - 4.8, z + 5.4, y + 0.3);
  pod(x - 7.2, z + 10.7, y + 6);
  pod(x + 7.2, z - 6.5, y + 6);
  // Ruta real para regresiones de locomoción; no se teletransporta al personaje.
  world.citadel = {
    x, z, baseY: y, towerHeight: 65.82,
    route: [
      [14.5, 0, 15], [14.5, 3, -1.5], [10.5, 3, -1.5],
      [10.5, 6, 13], [7.5, 6, 13], [0, 6, 13],
    ].map(([dx, dy, dz]) => ({ x: x + dx, y: y + dy, z: z + dz })),
    lobbyRoute: [[0, 11.5], [0, 7], [0, 0], [0, -8.5]].map(([dx, dz]) => ({ x: x + dx, y: y + 0.3, z: z + dz })),
  };
}
