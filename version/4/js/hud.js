// Interfaz en pantalla.
import { ARENA } from './util.js';
import { biomeAt, biomeColor, heightAt, isLand } from './terrain.js';
import { AMMO } from './weapons.js';
import { SLOTS } from './inventory.js';
import { ITEM_COLOR } from './items.js';

const $ = (id) => document.getElementById(id);
const hex = (n) => '#' + n.toString(16).padStart(6, '0');
const BIOMES = { compound: 'Distrito Cero', forest: 'Bosque Esmeralda', snow: 'Cumbres Boreales', desert: 'Dunas Ámbar', beach: 'Costa Serena', meadow: 'Praderas', ocean: 'Costa Serena' };

export class Hud {
  constructor() {
    this.el = $('hud');
    this.cross = $('crosshair');
    this.hitEl = $('hitmarker');
    this.actionBar = $('reloadbar');
    this.actionLabel = $('actionlabel');
    this.vig = $('vignette');
    this.storm = $('stormtint');
    this.dmgDir = $('dmgdir');
    this.promptEl = $('prompt');
    this.toastEl = $('toast');
    this.feedEl = $('feed');
    this.scopeEl = $('scope');
    this.flyEl = $('flybar');
    this.bagEl = $('bag');
    this.map = $('minimap').getContext('2d');
    this.mapBg = null;
    this.hitT = 0; this.vigT = 0; this.dirT = 0; this.toastT = 0; this.dirAngle = 0;
    this.promptText = '';
    this.last = {};
    this.icons = {};
    this.invSig = '';
  }

  // Iconos de los objetos (imágenes generadas a partir de los modelos 3D).
  setIcons(icons) { this.icons = icons || {}; }

  start(game) {
    this.game = game;
    this.el.classList.remove('hidden');
    $('buildbar').classList.toggle('hidden', game.mode !== 'build');
    this.feedEl.innerHTML = '';
    this.last = {};
    this.invSig = '';
    this.hitT = this.vigT = this.dirT = this.toastT = 0;
    const slots = $('slots');
    slots.innerHTML = '';
    for (let i = 0; i < SLOTS; i++) {
      const d = document.createElement('div');
      d.className = 'slot empty';
      d.innerHTML = `<kbd>${i + 1}</kbd><img alt=""><span class="qty"></span>`;
      slots.appendChild(d);
    }
    this.slotEls = [...slots.children];
    this.pieceEls = [...document.querySelectorAll('#buildbar .piece')];
    $('keys').innerHTML = (game.mode === 'build' ? 'Q/F/Z construir · ' : '') +
      'G soltar · Tab inventario · C agacharse · Mayús+C deslizarse · salta contra un borde para trepar · P volar';
    this.bakeMap(game.world);
  }

  hide() { this.el.classList.add('hidden'); }

  set(id, value) {
    if (this.last[id] === value) return;
    this.last[id] = value;
    $(id).textContent = value;
  }

  toggle(el, name, on) {
    const key = el.id + ':' + name;
    if (this.last[key] === on) return;
    this.last[key] = on;
    el.classList.toggle(name, on);
  }

  bakeMap(world) {
    const c = document.createElement('canvas');
    c.width = c.height = 170;
    const g = c.getContext('2d'), k = 170 / (ARENA * 2);
    const pixels = g.createImageData(170, 170);
    for (let py = 0; py < 170; py++) for (let px = 0; px < 170; px++) {
      const x = (px + 0.5) / k - ARENA, z = (py + 0.5) / k - ARENA;
      const land = isLand(x, z);
      const color = land ? biomeColor(x, z) : 0x23647d;
      const height = heightAt(x, z);
      const shade = land ? 0.84 + Math.min(height, 40) / 180 : 1;
      const i = (py * 170 + px) * 4;
      pixels.data[i] = ((color >> 16) & 255) * shade;
      pixels.data[i + 1] = ((color >> 8) & 255) * shade;
      pixels.data[i + 2] = (color & 255) * shade;
      pixels.data[i + 3] = 255;
    }
    g.putImageData(pixels, 0, 0);
    for (const b of world.boxes) {
      if (b.piece || b.max.y > 30 || b.trunk) continue;
      g.fillStyle = b.max.y >= 2.5 ? '#2a1d2c' : '#4a3438';
      g.fillRect((b.min.x + ARENA) * k, (b.min.z + ARENA) * k, Math.max(1.5, (b.max.x - b.min.x) * k), Math.max(1.5, (b.max.z - b.min.z) * k));
    }
    g.strokeStyle = 'rgba(232,248,255,0.65)';
    g.lineWidth = 1;
    for (const point of world.landmarks || []) {
      g.strokeRect((point.x + ARENA) * k - 2, (point.z + ARENA) * k - 2, 4, 4);
    }
    this.mapBg = c;
  }

  hitmarker(head, kill) {
    this.hitT = kill ? 0.4 : 0.18;
    this.hitEl.className = kill ? 'kill' : head ? 'head' : '';
  }

  hurt(amount, angle) {
    this.vigT = Math.min(1, this.vigT + 0.35 + amount * 0.02);
    if (angle !== null) { this.dirT = 1; this.dirAngle = angle; }
  }

  prompt(html) {
    if (html === this.promptText) return;
    this.promptText = html;
    if (html) this.promptEl.innerHTML = html;
    this.promptEl.classList.toggle('on', !!html);
  }

  toast(text) {
    this.toastEl.textContent = text;
    this.toastT = 1.6;
  }

  feed(html, mine) {
    const d = document.createElement('div');
    d.innerHTML = html;
    if (mine) d.className = 'me';
    this.feedEl.prepend(d);
    while (this.feedEl.children.length > 5) this.feedEl.lastChild.remove();
    setTimeout(() => d.remove(), 6000);
  }

  // Huecos del inventario: solo se redibujan cuando cambia su contenido.
  drawInventory(p) {
    const inv = p.inv;
    const sig = inv.slots.map((s) => (s ? `${s.id}:${s.type === 'weapon' ? s.mag : s.count}` : '-')).join('|') +
      `#${inv.selected}#${p.buildType || ''}#${Object.values(inv.ammo).join(',')}#${p.mats}`;
    if (sig === this.invSig) return;
    this.invSig = sig;
    inv.slots.forEach((s, i) => {
      const el = this.slotEls[i], img = el.children[1], qty = el.children[2];
      el.className = 'slot' + (s ? '' : ' empty') + (i === inv.selected && !p.buildType ? ' on' : '');
      if (s) {
        el.style.setProperty('--c', hex(ITEM_COLOR[s.id]));
        const icon = this.icons[s.id];
        if (icon && img.getAttribute('src') !== icon) img.src = icon;
        img.style.visibility = icon ? 'visible' : 'hidden';
        img.alt = s.def.name;
        qty.textContent = s.type === 'weapon' ? s.mag : '×' + s.count;
      } else {
        img.style.visibility = 'hidden';
        img.alt = '';
        qty.textContent = '';
      }
    });
    // Panel de inventario (Tab)
    const rows = inv.slots.map((s, i) => {
      if (!s) return `<li class="${i === inv.selected ? 'on' : ''}"><kbd>${i + 1}</kbd><span class="none">Vacío</span></li>`;
      const detail = s.type === 'weapon'
        ? `${s.mag} / ${s.def.mag} · munición ${AMMO[s.def.ammo].name.toLowerCase()} · daño ${s.def.dmg}${s.def.pellets > 1 ? ' × ' + s.def.pellets : ''}`
        : `×${s.count} · +${s.def.amount} ${s.def.stat === 'shield' ? 'escudo' : 'integridad'} en ${s.def.time} s`;
      const icon = this.icons[s.id] ? `<img src="${this.icons[s.id]}" alt="">` : '<i></i>';
      return `<li class="${i === inv.selected ? 'on' : ''}" style="--c:${hex(ITEM_COLOR[s.id])}"><kbd>${i + 1}</kbd>${icon}<span><b>${s.def.name}</b><em>${detail}</em></span></li>`;
    }).join('');
    const ammo = Object.keys(AMMO).map((t) => `<span style="--c:${hex(ITEM_COLOR[t])}"><b>${inv.ammo[t]}</b>${AMMO[t].name}</span>`).join('');
    this.bagEl.innerHTML = `<h3>Inventario</h3><ul>${rows}</ul><div class="ammo">${ammo}</div>` +
      '<p><kbd>1</kbd>–<kbd>5</kbd> o rueda: elegir · <kbd>Tab</kbd> + número: mover de hueco · <kbd>G</kbd>: soltar · <kbd>E</kbd>: recoger o cambiar</p>';
  }

  update(dt) {
    const g = this.game, p = g.player, w = p.weapon, cur = p.inv.current;
    const biome = biomeAt(p.body.x, p.body.z);
    this.set('biomename', BIOMES[biome] || biome);
    this.set('healthnum', Math.ceil(Math.max(0, p.health)));
    this.set('shieldnum', Math.ceil(p.shield));
    $('healthfill').style.width = Math.max(0, p.health) + '%';
    $('shieldfill').style.width = p.shield + '%';
    this.toggle($('healthfill').parentElement, 'low', p.health <= 30);

    // Munición y objeto en la mano
    if (p.buildType) { this.set('ammomag', p.mats); this.set('ammores', 'placas'); this.set('weaponname', 'Emisor de placas'); }
    else if (w) { this.set('ammomag', w.mag); this.set('ammores', '/ ' + p.inv.ammo[w.def.ammo]); this.set('weaponname', w.def.name); }
    else if (cur) { this.set('ammomag', '×' + cur.count); this.set('ammores', 'clic: usar'); this.set('weaponname', cur.def.name); }
    else { this.set('ammomag', '–'); this.set('ammores', ''); this.set('weaponname', 'Manos vacías'); }
    this.toggle($('ammo'), 'empty', !!w && !p.buildType && w.mag === 0);
    this.drawInventory(p);
    this.toggle(this.bagEl, 'hidden', !(g.input.down('Tab') && p.alive));

    this.set('alive', g.aliveCount);
    this.set('kills', p.kills);
    if (g.mode === 'build') {
      this.set('matsnum', p.mats);
      this.toggle($('mats'), 'low', p.mats < 10);
      this.pieceEls.forEach((el) => el.classList.toggle('on', el.dataset.type === p.buildType));
    }

    // Mira: se abre y se cierra con la dispersión real del arma
    this.toggle(this.cross, 'build', !!p.buildType);
    this.toggle(this.cross, 'item', !p.buildType && !w);
    this.toggle(this.cross, 'hidden', p.scoped || p.flying);
    this.toggle(this.scopeEl, 'hidden', !p.scoped);
    const pxPerDeg = innerHeight / g.camera.fov;
    this.cross.style.setProperty('--gap', (4 + p.spread * pxPerDeg).toFixed(1) + 'px');
    this.hitT = Math.max(0, this.hitT - dt);
    this.hitEl.style.opacity = Math.min(1, this.hitT * 8);
    if (p.using) {
      this.actionBar.style.opacity = 1;
      this.actionBar.firstElementChild.style.width = (100 * p.using.t / p.using.def.time) + '%';
      this.set('actionlabel', 'Usando ' + p.using.def.name.toLowerCase());
    } else if (p.reloading && w && !p.buildType) {
      this.actionBar.style.opacity = 1;
      this.actionBar.firstElementChild.style.width = (100 * p.reloadT / w.def.reload) + '%';
      this.set('actionlabel', 'Recargando');
    } else { this.actionBar.style.opacity = 0; this.set('actionlabel', ''); }

    // Modo vuelo
    this.toggle(this.flyEl, 'hidden', !p.flying);
    if (p.flying) {
      const b = p.body, boost = g.input.down('ShiftLeft') ? 3 : 1;
      this.set('flyinfo', `${Math.round(p.flySpeed * boost)} m/s · X ${Math.round(b.x)} · Z ${Math.round(b.z)} · altura ${Math.round(b.y)} m`);
    }

    // Daño
    this.vigT = Math.max(0, this.vigT - dt * 1.4);
    const low = p.alive && p.health <= 30 ? 0.25 + 0.1 * Math.sin(performance.now() * 0.006) : 0;
    this.vig.style.opacity = Math.max(this.vigT, low);
    this.dirT = Math.max(0, this.dirT - dt * 1.2);
    this.dmgDir.style.opacity = this.dirT;
    if (this.dirT > 0) this.dmgDir.style.transform = `rotate(${this.dirAngle}rad)`;

    this.toastT = Math.max(0, this.toastT - dt);
    this.toastEl.style.opacity = Math.min(1, this.toastT * 2);

    // Tormenta
    const z = g.zone, out = p.alive && !p.flying && z.outside(p.body.x, p.body.z);
    this.toggle($('zonewarn'), 'on', out);
    this.storm.style.opacity = (g.stormK || 0) * 0.55;
    this.toggle($('zoneinfo'), 'closing', z.closing);
    this.set('zonelabel', z.done ? 'Tormenta cerrada' : z.closing ? 'La tormenta avanza' : 'Avanza en');
    const s = Math.max(0, Math.ceil(z.timer));
    this.set('zonetime', z.done ? '' : Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'));

    this.drawMap();
  }

  drawMap() {
    const g = this.game, c = this.map, k = 170 / (ARENA * 2), p = g.player, z = g.zone;
    c.drawImage(this.mapBg, 0, 0);
    if (g.build) {
      c.fillStyle = '#b48cff';
      for (const pc of g.build.pieces.values()) c.fillRect((pc.mesh.position.x + ARENA) * k - 1.5, (pc.mesh.position.z + ARENA) * k - 1.5, 3, 3);
    }
    c.fillStyle = '#ffb347';
    for (const pod of g.items.pods) if (!pod.open) c.fillRect((pod.x + ARENA) * k - 1.5, (pod.z + ARENA) * k - 1.5, 3, 3);
    // Zona: oscurecer fuera
    c.save();
    c.beginPath();
    c.rect(0, 0, 170, 170);
    c.arc((z.x + ARENA) * k, (z.z + ARENA) * k, Math.max(0.5, z.radius * k), 0, Math.PI * 2, true);
    c.fillStyle = 'rgba(255,70,40,0.35)';
    c.fill('evenodd');
    c.restore();
    c.strokeStyle = '#ffb08a'; c.lineWidth = 1.5;
    c.beginPath(); c.arc((z.x + ARENA) * k, (z.z + ARENA) * k, Math.max(0.5, z.radius * k), 0, Math.PI * 2); c.stroke();
    if (!z.done) {
      c.strokeStyle = 'rgba(255,255,255,0.8)'; c.lineWidth = 1; c.setLineDash([3, 3]);
      c.beginPath(); c.arc((z.x + ARENA) * k, (z.z + ARENA) * k, Math.max(0.5, z.nextRadius * k), 0, Math.PI * 2); c.stroke();
      c.setLineDash([]);
    }
    // Jugador
    c.save();
    c.translate((p.body.x + ARENA) * k, (p.body.z + ARENA) * k);
    c.rotate(-p.yaw);
    c.fillStyle = '#2de2c8'; c.strokeStyle = '#06241f'; c.lineWidth = 1;
    c.beginPath(); c.moveTo(0, -6); c.lineTo(4.5, 5); c.lineTo(0, 2.5); c.lineTo(-4.5, 5); c.closePath();
    c.fill(); c.stroke();
    c.restore();
  }
}
