// Cápsulas de suministro y objetos del suelo: armas y consumibles para el
// inventario, munición por tipo y placas de construcción.
import * as THREE from 'three';
import { WEAPONS, AMMO } from './weapons.js';
import { weaponItem, useItem } from './inventory.js';

// Color de cada cosa: halo en el suelo, haz de luz e interfaz.
export const ITEM_COLOR = {
  rifle: 0x2de2c8, shotgun: 0xff8a3c, smg: 0xf4d04d, sniper: 0xff4d5e,
  shield: 0x5ab8ff, med: 0x3ddc84, mats: 0x9b6bff,
  light: 0xf4d04d, medium: 0x2de2c8, shells: 0xff8a3c, heavy: 0xff4d5e,
};
// Modelo y largo en metros de cada arma tirada en el suelo.
const GUN_MODEL = { rifle: ['gun_rifle', 0.95], shotgun: ['gun_shotgun', 0.98], smg: ['gun_smg', 0.6], sniper: ['gun_sniper', 1.3] };
const POD_WEAPONS = [['rifle', 30], ['shotgun', 24], ['sniper', 20], ['smg', 26]];
const AMMO_OF = (id) => WEAPONS[id].ammo;

// Con 50 rivales y las máquinas sin bando, el suelo se llenaría de botín que
// nadie recoge. Tope de objetos, a qué distancia del jugador se puede retirar
// el más antiguo y a partir de cuál dejan de dibujarse y de animarse.
export const LOOT = { MAX: 90, KEEP_R: 45, DRAW_R: 95 };

// Índice del objeto que hay que retirar cuando se pasa del tope: el más antiguo
// que no haya soltado el jugador y esté a más de `keepR` metros de él; si todos
// están cerca, el más lejano de esos. -1 si no hay ninguno retirable.
export function staleLoot(pickups, px, pz, keepR = LOOT.KEEP_R) {
  let far = -1, farD = -1;
  for (let i = 0; i < pickups.length; i++) {
    const pk = pickups[i];
    if (pk.manual) continue;
    const d = Math.hypot(pk.x - px, pk.z - pz);
    if (d > keepR) return i; // la lista va por orden de llegada
    if (d > farD) { farD = d; far = i; }
  }
  return far;
}

function pick(table) {
  let total = 0;
  for (const [, w] of table) total += w;
  let r = Math.random() * total;
  for (const [value, w] of table) { r -= w; if (r <= 0) return value; }
  return table[0][0];
}

// Material de un modelo con algo de luz propia, para que destaque en sombra.
function lit(material, intensity) {
  const m = material.clone();
  m.emissive = new THREE.Color(0xffffff);
  m.emissiveMap = m.map;
  m.emissiveIntensity = intensity;
  return m;
}

export class Items {
  constructor(game) {
    this.game = game;
    this.scene = game.scene;
    this.assets = game.assets || null;
    this.pickups = [];
    this.pods = [];
    this.fallbackGeo = new THREE.OctahedronGeometry(0.26, 0);
    this.haloGeo = new THREE.CircleGeometry(0.46, 22);
    this.haloGeo.rotateX(-Math.PI / 2);
    this.beamGeo = new THREE.CylinderGeometry(0.035, 0.035, 2.6, 6, 1, true);
    this.beamGeo.translate(0, 1.3, 0);
    this.mats = {};      // caché de materiales por color
    this.visuals = {};   // caché de piezas iluminadas por modelo

    const bodyMat = new THREE.MeshStandardMaterial({ color: 0x2b2738, roughness: 0.5, metalness: 0.5, flatShading: true });
    const glow = new THREE.MeshStandardMaterial({ color: 0xffb347, emissive: 0xffb347, emissiveIntensity: 2.2 });
    const off = new THREE.MeshStandardMaterial({ color: 0x3a3440, roughness: 0.8 });
    const beamMat = new THREE.MeshBasicMaterial({ color: 0xffb347, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false });
    const beamGeo = new THREE.CylinderGeometry(0.05, 0.05, 14, 6);
    const podModel = this.assets?.model?.('pod');
    const podOn = podModel ? podModel.parts.map((p) => lit(p.material, 0.45)) : null;
    const podOff = podModel ? podModel.parts.map((p) => { const m = p.material.clone(); m.color.setHex(0x8d8a93); return m; }) : null;

    for (const p of game.world.pods) {
      const y = p.y || 0;
      const g = new THREE.Group();
      const beam = new THREE.Mesh(beamGeo, beamMat);
      beam.position.y = 7.8;
      let lid = null, band = null, meshes = null;
      if (podModel) {
        // Largo de 1,6 m sobre el eje X, como la caja de colisión.
        const s = podModel.size, k = 1.6 / s.x;
        meshes = podModel.parts.map((part, i) => {
          const mesh = new THREE.Mesh(part.geometry, podOn[i]);
          mesh.scale.set(s.x * k, s.y * k, s.z * k);
          mesh.castShadow = mesh.receiveShadow = true;
          g.add(mesh);
          return mesh;
        });
      } else {
        const base = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.75, 0.95), bodyMat);
        base.position.y = 0.375;
        band = new THREE.Mesh(new THREE.BoxGeometry(1.54, 0.12, 0.99), glow);
        band.position.y = 0.5;
        lid = new THREE.Group();
        lid.position.set(0, 0.75, -0.475);
        const lidMesh = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.14, 0.95), bodyMat);
        lidMesh.position.set(0, 0.07, 0.475);
        lid.add(lidMesh);
        g.add(base, band, lid);
        g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
      }
      g.add(beam);
      g.position.set(p.x, y, p.z);
      this.scene.add(g);
      game.world.addBox(p.x - 0.75, y, p.z - 0.475, p.x + 0.75, y + 0.8, p.z + 0.475);
      this.pods.push({ x: p.x, y, z: p.z, open: false, group: g, lid, band, beam, off, meshes, podOff, t: 0 });
    }
  }

  basic(color, opacity) {
    const key = `${color}:${opacity}`;
    if (!this.mats[key]) this.mats[key] = new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    return this.mats[key];
  }

  // Malla de un modelo a tamaño natural: `size` es la altura o, si `byLength`, el largo.
  visual(modelName, size, byLength, color) {
    const model = this.assets?.model?.(modelName);
    if (!model) {
      const key = `fallback:${color}`;
      if (!this.mats[key]) this.mats[key] = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 1.4, roughness: 0.3, flatShading: true });
      const mesh = new THREE.Mesh(this.fallbackGeo, this.mats[key]);
      mesh.position.y = 0.3;
      return mesh;
    }
    if (!this.visuals[modelName]) this.visuals[modelName] = model.parts.map((p) => ({ geometry: p.geometry, material: lit(p.material, 0.4) }));
    const s = model.size, k = size / (byLength ? s.z : s.y), group = new THREE.Group();
    for (const p of this.visuals[modelName]) {
      const mesh = new THREE.Mesh(p.geometry, p.material);
      mesh.scale.set(s.x * k, s.y * k, s.z * k); // sin sombra: flotan sobre un halo y son muchos
      group.add(mesh);
    }
    return group;
  }

  // Pone un objeto en el suelo. `what` describe su contenido:
  //   { kind: 'weapon' | 'use', item }   { kind: 'ammo', ammo, amount }   { kind: 'mats', amount }
  // `manual`: solo se recoge con E (lo que suelta el jugador).
  drop(what, x, y, z, { manual = false } = {}) {
    y = Math.max(y, this.game.world.groundHeight(x, z));
    let mesh, color, lift = 0.3, beam = null;
    if (what.kind === 'weapon') {
      const [model, length] = GUN_MODEL[what.item.id];
      color = ITEM_COLOR[what.item.id];
      mesh = this.visual(model, length, true, color);
      lift = 0.42;
      beam = new THREE.Mesh(this.beamGeo, this.basic(color, 0.3));
    } else if (what.kind === 'use') {
      color = ITEM_COLOR[what.item.id];
      mesh = this.visual(what.item.def.model, what.item.id === 'shield' ? 0.6 : 0.52, false, color);
    } else if (what.kind === 'ammo') {
      color = ITEM_COLOR[what.ammo];
      mesh = this.visual('pickup_ammo', 0.46, false, color);
    } else {
      color = ITEM_COLOR.mats;
      mesh = this.visual('pickup_mats', 0.48, false, color);
    }
    mesh.position.set(x, y + lift, z);
    const halo = new THREE.Mesh(this.haloGeo, this.basic(color, 0.5));
    halo.position.set(x, y + 0.06, z);
    this.scene.add(mesh, halo);
    if (beam) { beam.position.set(x, y + 0.05, z); this.scene.add(beam); }
    const pk = { ...what, mesh, halo, beam, lift, x, y, z, manual, t: Math.random() * 6, age: 0, shown: true };
    this.pickups.push(pk);
    if (this.pickups.length > LOOT.MAX) {
      const b = this.game.player.body, old = staleLoot(this.pickups, b.x, b.z);
      if (old >= 0 && this.pickups[old] !== pk) this.remove(this.pickups[old]);
    }
    return pk;
  }

  dropAmmo(type, packs, x, y, z) {
    return this.drop({ kind: 'ammo', ammo: type, amount: Math.round(AMMO[type].pack * packs) }, x, y, z);
  }

  // Botín alrededor de un punto. `weapon`: { id, mag } que cae con seguridad
  // (el arma de un rival); `rich`: contenido de una cápsula.
  dropLoot(x, y, z, { weapon = null, rich = false } = {}) {
    const build = this.game.mode === 'build';
    const spots = [[0.95, 0], [-0.55, 0.85], [-0.55, -0.85], [0.35, 1.25], [0.35, -1.25]];
    const list = [];
    const id = weapon ? weapon.id : rich ? pick(POD_WEAPONS) : null;
    if (id) {
      list.push({ kind: 'weapon', item: weaponItem(id, weapon ? weapon.mag : WEAPONS[id].mag) });
      list.push({ kind: 'ammo', ammo: AMMO_OF(id), amount: Math.round(AMMO[AMMO_OF(id)].pack * (rich ? 2 : 1.5)) });
    }
    if (rich || Math.random() < 0.45) list.push({ kind: 'use', item: useItem(Math.random() < 0.5 ? 'shield' : 'med', rich && Math.random() < 0.35 ? 2 : 1) });
    if (build) list.push({ kind: 'mats', amount: 50 });
    else if (rich) {
      // Munición para un arma que el jugador ya lleve, o ligera por defecto.
      const carried = this.game.player.inv.slots.find((s) => s && s.type === 'weapon' && s.id !== id);
      list.push({ kind: 'ammo', ammo: carried ? carried.def.ammo : 'light', amount: AMMO[carried ? carried.def.ammo : 'light'].pack });
    }
    list.slice(0, spots.length).forEach((what, n) => this.drop(what, x + spots[n][0], y, z + spots[n][1]));
  }

  nearestPod(b) {
    let best = null, bd = 2.6;
    for (const p of this.pods) {
      if (p.open) continue;
      const d = Math.hypot(p.x - b.x, p.z - b.z);
      if (d < bd && Math.abs(p.y - b.y) < 2) { bd = d; best = p; }
    }
    return best;
  }

  // ¿Se recogería solo al pasar por encima?
  auto(pk, inv) {
    if (pk.manual) return false;
    if (pk.kind === 'weapon') return !inv.has(pk.item.id) && inv.firstFree() >= 0;
    if (pk.kind === 'use') return inv.fits(pk.item);
    return true;
  }

  // Arma o consumible más cercano que necesita la tecla E.
  nearestLoot(b, inv) {
    let best = null, bd = 2.1;
    for (const pk of this.pickups) {
      if ((pk.kind !== 'weapon' && pk.kind !== 'use') || this.auto(pk, inv)) continue;
      const d = Math.hypot(pk.x - b.x, pk.z - b.z);
      if (d < bd && Math.abs(pk.y - b.y) < 2.2) { bd = d; best = pk; }
    }
    return best;
  }

  openPod(p) {
    if (p.open) return;
    p.open = true;
    if (p.band) p.band.material = p.off;
    if (p.meshes) p.meshes.forEach((mesh, i) => { mesh.material = p.podOff[i]; });
    p.beam.visible = false;
    const b = this.game.player.body;
    const dx = b.x - p.x, dz = b.z - p.z, d = Math.hypot(dx, dz) || 1;
    this.dropLoot(p.x + (dx / d) * 1.7, p.y, p.z + (dz / d) * 1.7, { rich: true });
    this.game.fx.sparkle?.(p.x, p.y + 0.9, p.z, 0xffb347, 16);
    this.game.sfx.pod();
  }

  remove(pk) {
    this.scene.remove(pk.mesh, pk.halo);
    if (pk.beam) this.scene.remove(pk.beam);
    const i = this.pickups.indexOf(pk);
    if (i >= 0) this.pickups.splice(i, 1);
  }

  // Recogida con E: entra en un hueco libre o se cambia por lo que hay en la mano.
  take(pk) {
    const g = this.game, pl = g.player, inv = pl.inv, item = pk.item;
    if (item.type === 'use') {
      const left = inv.add(item);
      if (left === 0) { this.remove(pk); pl.heldChanged(false); g.hud.toast(`+ ${item.def.name}`); g.sfx.pickup(item.id); return; }
      item.count = left;
    }
    if (inv.firstFree() >= 0) {
      inv.add(item);
      this.remove(pk);
    } else {
      const old = inv.replace(inv.selected, item);
      this.remove(pk);
      if (old) this.drop({ kind: old.type, item: old }, pk.x, pk.y, pk.z, { manual: true });
    }
    if (!inv.current) inv.selected = inv.slots.indexOf(item);
    pl.heldChanged(true);
    g.hud.toast(`+ ${item.def.name}`);
    g.sfx.pickup(item.type === 'weapon' ? 'ammo' : item.id);
  }

  // Recogida automática al pasar. Devuelve true si el objeto desaparece.
  collect(pk) {
    const g = this.game, pl = g.player, inv = pl.inv;
    if (pk.kind === 'ammo') {
      const got = inv.addAmmo(pk.ammo, pk.amount);
      if (!got) return false;
      g.hud.toast(`+${got} munición ${AMMO[pk.ammo].name.toLowerCase()}`);
      g.sfx.pickup('ammo');
      return true;
    }
    if (pk.kind === 'mats') {
      pl.mats = Math.min(999, pl.mats + pk.amount);
      g.hud.toast(`+${pk.amount} Placas`);
      g.sfx.pickup('mats');
      return true;
    }
    if (!this.auto(pk, inv)) return false;
    const item = pk.item, empty = !inv.current;
    const left = inv.add(item);
    if (item.type === 'use' && left > 0) { item.count = left; return false; }
    if (empty) inv.selected = Math.max(0, inv.slots.findIndex((s) => s && s.id === item.id));
    pl.heldChanged(empty);
    g.hud.toast(`+ ${item.def.name}`);
    g.sfx.pickup(item.type === 'weapon' ? 'ammo' : item.id);
    return true;
  }

  update(dt) {
    const pl = this.game.player, b = pl.body;
    for (const p of this.pods) {
      if (!p.open || p.t >= 1) continue;
      p.t = Math.min(1, p.t + dt * 4);
      if (p.lid) p.lid.rotation.x = -1.9 * p.t;
      else { // el modelo no tiene tapa suelta: da un pequeño bote al abrirse
        const k = Math.sin(Math.PI * p.t);
        p.group.scale.set(1 + 0.08 * k, 1 - 0.14 * k, 1 + 0.08 * k);
      }
    }
    const cam = this.game.camera?.position || b, far = LOOT.DRAW_R * LOOT.DRAW_R;
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const pk = this.pickups[i];
      pk.t += dt; pk.age += dt;
      // De lejos ni se dibuja ni se anima: un halo de medio metro no se ve a 95 m.
      const dx = pk.x - cam.x, dz = pk.z - cam.z, shown = dx * dx + dz * dz < far;
      if (shown !== pk.shown) {
        pk.shown = pk.mesh.visible = pk.halo.visible = shown;
        if (pk.beam) pk.beam.visible = shown;
      }
      if (!shown) continue;
      pk.mesh.position.y = pk.y + pk.lift + Math.sin(pk.t * 2.4) * 0.08;
      pk.mesh.rotation.y = pk.t * 1.5;
      const pulse = 1 + 0.12 * Math.sin(pk.t * 3.2);
      pk.halo.scale.set(pulse, 1, pulse);
      if (pl.alive && !pl.flying && !pl.drop && pk.age > 0.35 && Math.abs(pk.x - b.x) < 1.3 && Math.abs(pk.z - b.z) < 1.3 && Math.abs(pk.y - b.y) < 2.2) {
        if (this.collect(pk)) this.remove(pk);
      }
    }
  }
}
