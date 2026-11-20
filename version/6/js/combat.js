// Disparos por trazado de rayos contra el mundo y los personajes.
import * as THREE from 'three';
import { rayAABB } from './physics.js';
import { falloff } from './weapons.js';

const _p = new THREE.Vector3();
const _u = new THREE.Vector3(), _w = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0), RIGHT = new THREE.Vector3(1, 0, 0);
export const FX_RANGE = 250; // m: más lejos de la cámara, un disparo ajeno no deja efectos

// Rayo contra un personaje: esfera para la cabeza y caja para el cuerpo.
export function rayActor(a, ox, oy, oz, dx, dy, dz) {
  const b = a.body;
  // Las máquinas sin bando no tienen cabeza: una sola caja del ancho de su casco.
  if (a.npc) {
    const r = a.hitR, tn = rayAABB(ox, oy, oz, dx, dy, dz, b.x - r, b.y, b.z - r, b.x + r, b.y + b.h, b.z + r);
    return tn > 0 ? { t: tn, head: false } : null;
  }
  let t = -1, head = false;
  const hy = b.y + b.h - 0.17, hr = 0.21;
  const lx = b.x - ox, ly = hy - oy, lz = b.z - oz;
  const tca = lx * dx + ly * dy + lz * dz;
  if (tca > 0) {
    const d2 = lx * lx + ly * ly + lz * lz - tca * tca;
    if (d2 < hr * hr) { t = tca - Math.sqrt(hr * hr - d2); head = true; }
  }
  const tb = rayAABB(ox, oy, oz, dx, dy, dz, b.x - 0.34, b.y, b.z - 0.34, b.x + 0.34, b.y + b.h - 0.34, b.z + 0.34);
  if (tb > 0 && (t < 0 || tb < t - 0.05)) { t = tb; head = false; }
  return t > 0 ? { t, head } : null;
}

// Desvía una dirección dentro de un cono de `deg` grados.
export function spreadDir(dir, deg, out) {
  if (deg <= 0) return out.copy(dir);
  const ang = (deg * Math.PI / 180) * Math.sqrt(Math.random());
  const rot = Math.random() * Math.PI * 2;
  _u.crossVectors(dir, Math.abs(dir.y) > 0.95 ? RIGHT : UP).normalize();
  _w.crossVectors(dir, _u);
  const s = Math.sin(ang);
  return out.copy(dir).multiplyScalar(Math.cos(ang)).addScaledVector(_u, Math.cos(rot) * s).addScaledVector(_w, Math.sin(rot) * s).normalize();
}

// Un proyectil. `scale` ajusta el daño (los bots pegan menos): un número, o una
// función que lo decide según a quién alcanza la bala, que no siempre es a quien se apuntaba.
export function shoot(game, shooter, o, d, def, muzzle, scale) {
  const wh = game.world.raycast(o.x, o.y, o.z, d.x, d.y, d.z, def.range);
  let t = wh ? wh.t : def.range, victim = null, head = false;
  for (const a of game.actors) {
    if (a === shooter || !a.alive || a.flying || a.drop) continue;
    const r = rayActor(a, o.x, o.y, o.z, d.x, d.y, d.z);
    if (r && r.t < t) { t = r.t; victim = a; head = r.head; }
  }
  _p.set(o.x + d.x * t, o.y + d.y * t, o.z + d.z * t);
  // Un tiroteo entero a más de FX_RANGE de la cámara no gasta trazadoras ni chispas.
  const cam = game.camera ? game.camera.position : null;
  const seen = !cam || shooter.isPlayer || cam.distanceToSquared(muzzle) < FX_RANGE * FX_RANGE || cam.distanceToSquared(_p) < FX_RANGE * FX_RANGE;
  if (seen) game.fx.tracer(muzzle, _p, shooter.isPlayer ? 0xffe2a8 : shooter.tracer || 0xff8a5c);
  if (victim) {
    const dmg = def.dmg * falloff(def, t) * (head ? def.head : 1) * (typeof scale === 'function' ? scale(victim) : scale);
    if (seen) game.fx.hitRobot(_p, d.x, d.y, d.z, victim.shield > 0);
    game.damageActor(victim, dmg, shooter, head, _p);
  } else if (wh) {
    // Cada superficie responde a su manera: tierra, chispas o chisporroteo de placa.
    const piece = wh.collider && wh.collider.piece;
    const kind = piece ? 'energy' : wh.kind === 'ground' ? 'dirt' : 'metal';
    if (seen) game.fx.hitWorld(_p, wh.nx, wh.ny, wh.nz, kind);
    if (piece) game.build.damage(piece, def.dmg * def.struct * (shooter.isPlayer ? 1 : 0.7));
    if (seen) game.sfx.impactAt(kind, _p.x, _p.y, _p.z);
  }
  // Bala ajena que pasa rozando la cabeza del jugador.
  if (!shooter.isPlayer && victim !== game.player && game.player.alive) {
    const pb = game.player.body, hx = pb.x - o.x, hy = pb.y + pb.h - 0.2 - o.y, hz = pb.z - o.z;
    const along = hx * d.x + hy * d.y + hz * d.z;
    if (along > 2 && along < t && hx * hx + hy * hy + hz * hz - along * along < 2.6) game.sfx.whiz();
  }
}
