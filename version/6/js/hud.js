// Interfaz en pantalla.
import { ARENA } from './util.js';
import { biomeAt, biomeColor, heightAt, isLand } from './terrain.js';
import { AMMO } from './weapons.js';
import { SLOTS } from './inventory.js';
import { ITEM_COLOR } from './items.js';
import { brakeHeight } from './drop.js';

const $ = (id) => document.getElementById(id);
const hex = (n) => '#' + n.toString(16).padStart(6, '0');
const NPC_MARK = 48; // m: a esta distancia del jugador, drones y sabuesos salen en el minimapa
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
    this.dropEl = $('dropbar');
    this.stamEl = $('staminafill');
    this.bagEl = $('bag');
    this.map = $('minimap').getContext('2d');
    this.mapBg = null;
    this.shieldVig = $('shieldvig');
    this.shieldBar = $('shieldbar');
    this.enemyEl = $('enemybar');
    this.enemyShield = $('enemyshield');
    this.enemyHealth = $('enemyhealth');
    this.enemyRef = null; this.enemyT = 0;
    this.shVigT = 0; this.shHitT = 0; this.shBreakT = 0; this.shUpT = 0;
    this.hitT = 0; this.vigT = 0; this.dirT = 0; this.toastT = 0; this.dirAngle = 0;
    this.promptText = '';
    this.last = {};
    this.icons = {};
    this.invSig = '';
    this.inventorySource = null;
    this.inventoryDrag = null;
    this.bindInventory();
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
    this.shVigT = this.shHitT = this.shBreakT = this.shUpT = this.enemyT = 0;
    this.enemyRef = null;
    this.enemyEl.style.opacity = 0;
    const slots = $('slots');
    slots.innerHTML = '';
    for (let i = 0; i < SLOTS; i++) {
      const d = document.createElement('div');
      d.className = 'slot empty';
      d.innerHTML = `<kbd>${i + 1}</kbd><img alt=""><span class="qty"></span>`;
      slots.appendChild(d);
    }
    this.slotEls = [...slots.children];
    this.createInventoryPanel();
    this.setInventoryOpen(false);
    const difficulty = $('difficultystat');
    if (difficulty) difficulty.textContent = game.difficulty?.label || 'Normal';
    this.pieceEls = [...document.querySelectorAll('#buildbar .piece')];
    $('keys').innerHTML = (game.mode === 'build' ? 'Q/F/Z construir · ' : '') +
      'G soltar · Tab inventario · C agacharse · Mayús+C deslizarse · salta contra un borde para trepar · P volar';
    this.bakeMap(game.world);
  }

  hide() { this.el.classList.add('hidden'); }

  createInventoryPanel() {
    this.bagEl.setAttribute('role', 'dialog');
    this.bagEl.setAttribute('aria-modal', 'true');
    this.bagEl.setAttribute('aria-labelledby', 'bag-title');
    this.bagEl.innerHTML = '<header class="bag-header"><h3 id="bag-title">Inventario</h3>' +
      '<button type="button" data-inventory-close aria-label="Cerrar inventario">Cerrar <kbd>Tab</kbd></button></header>' +
      '<ul></ul><div class="ammo"></div><p id="bag-status" role="status" aria-live="polite">Arrastra un objeto a otro hueco, o haz clic en el origen y después en el destino.</p>' +
      '<p class="bag-help"><kbd>1</kbd>–<kbd>5</kbd>: origen y destino · <kbd>Tab</kbd> / <kbd>Esc</kbd>: cerrar<br>La partida continúa mientras organizas el equipo.</p>';
    const list = this.bagEl.querySelector('ul');
    this.bagSlotEls = [];
    for (let i = 0; i < SLOTS; i++) {
      const row = document.createElement('li');
      row.className = 'inventory-slot'; row.dataset.slot = String(i);
      row.setAttribute('role', 'button'); row.tabIndex = 0;
      row.innerHTML = `<kbd>${i + 1}</kbd><img alt="" draggable="false"><span><b></b><em></em></span>`;
      list.appendChild(row); this.bagSlotEls.push(row);
    }
    const ammo = this.bagEl.querySelector('.ammo');
    this.bagAmmoEls = {};
    for (const type of Object.keys(AMMO)) {
      const el = document.createElement('span');
      el.style.setProperty('--c', hex(ITEM_COLOR[type]));
      el.innerHTML = `<b>0</b>${AMMO[type].name}`;
      ammo.appendChild(el); this.bagAmmoEls[type] = el.firstElementChild;
    }
    this.bagStatus = this.bagEl.querySelector('#bag-status');
  }

  setInventoryOpen(open) {
    this.inventorySource = null;
    this.inventoryDrag = null;
    this.toggle(this.bagEl, 'hidden', !open);
    this.bagEl.setAttribute('aria-hidden', String(!open));
    this.markInventorySlots();
    if (open && this.game) {
      this.drawInventory(this.game.player);
      this.bagStatus.textContent = 'Arrastra un objeto a otro hueco, o haz clic en el origen y después en el destino.';
      this.bagSlotEls[this.game.player.inv.selected]?.focus({ preventScroll: true });
    } else if (this.bagEl.contains(document.activeElement)) document.activeElement.blur();
  }

  markInventorySlots(target = null) {
    for (let i = 0; i < (this.bagSlotEls?.length || 0); i++) {
      const el = this.bagSlotEls[i];
      el.classList.toggle('moving', i === this.inventorySource || i === this.inventoryDrag?.index);
      el.classList.toggle('drop-target', i === target);
      el.setAttribute('aria-pressed', String(i === this.inventorySource));
    }
  }

  activateInventorySlot(index) {
    const p = this.game?.player;
    if (!this.game?.inventoryOpen || !p?.alive || !Number.isInteger(index) || index < 0 || index >= SLOTS) return;
    if (this.inventorySource === null) {
      if (!p.inv.slots[index]) return;
      this.inventorySource = index;
      this.bagStatus.textContent = `${p.inv.slots[index].def.name}: elige el hueco de destino.`;
    } else if (this.inventorySource === index) {
      this.inventorySource = null;
      this.bagStatus.textContent = 'Selección cancelada. Elige un objeto para moverlo.';
    } else this.moveInventory(this.inventorySource, index);
    this.markInventorySlots();
  }

  moveInventory(from, to) {
    if (!this.game?.inventoryOpen) return false;
    const moved = this.game.player.moveInventoryItem(from, to);
    this.inventorySource = null;
    this.inventoryDrag = null;
    this.markInventorySlots();
    if (moved) {
      this.bagStatus.textContent = `Objeto movido al hueco ${to + 1}.`;
      this.invSig = '';
      this.drawInventory(this.game.player);
    }
    return moved;
  }

  bindInventory() {
    const slotAt = (event) => {
      const row = event.target.closest?.('[data-slot]');
      return row && this.bagEl.contains(row) ? Number(row.dataset.slot) : null;
    };
    this.bagEl.addEventListener('click', (e) => {
      if (!this.game?.inventoryOpen) return;
      if (e.target.closest?.('[data-inventory-close]')) { this.game.setInventoryOpen(false); return; }
      const i = slotAt(e);
      if (i !== null) this.activateInventorySlot(i);
    });
    this.bagEl.addEventListener('keydown', (e) => {
      if (!this.game?.inventoryOpen) return;
      const i = slotAt(e);
      if (i !== null && (e.code === 'Enter' || e.code === 'Space')) {
        e.preventDefault(); this.activateInventorySlot(i);
      } else if (i !== null && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
        e.preventDefault();
        this.bagSlotEls[(i + (e.code === 'ArrowUp' || e.code === 'ArrowLeft' ? SLOTS - 1 : 1)) % SLOTS].focus();
      }
    });
    addEventListener('keydown', (e) => {
      if (!this.game?.inventoryOpen || e.repeat || !/^Digit[1-5]$/.test(e.code)) return;
      e.preventDefault(); this.activateInventorySlot(Number(e.code.slice(-1)) - 1);
    });
    this.bagEl.addEventListener('dragstart', (e) => {
      const i = slotAt(e), item = i === null ? null : this.game?.player.inv.slots[i];
      if (!this.game?.inventoryOpen || !item) { e.preventDefault(); return; }
      this.inventorySource = null;
      this.inventoryDrag = { index: i, item };
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', String(i));
      this.bagStatus.textContent = `${item.def.name}: arrastra al hueco de destino.`;
      this.markInventorySlots();
    });
    this.bagEl.addEventListener('dragover', (e) => {
      const i = slotAt(e);
      if (!this.game?.inventoryOpen || !this.inventoryDrag || i === null) return;
      e.preventDefault(); e.dataTransfer.dropEffect = 'move'; this.markInventorySlots(i);
    });
    this.bagEl.addEventListener('dragleave', (e) => {
      if (!e.currentTarget.contains(e.relatedTarget)) this.markInventorySlots();
    });
    this.bagEl.addEventListener('drop', (e) => {
      const i = slotAt(e), drag = this.inventoryDrag;
      if (!this.game?.inventoryOpen || !drag || i === null) return;
      e.preventDefault();
      // Solo aceptamos un arrastre de esta partida y del mismo objeto.
      if (this.game.player.inv.slots[drag.index] === drag.item) this.moveInventory(drag.index, i);
      else { this.inventoryDrag = null; this.markInventorySlots(); }
    });
    this.bagEl.addEventListener('dragend', () => { this.inventoryDrag = null; this.markInventorySlots(); });
  }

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

  // Marca de impacto: azul si lo encajó el escudo, grande y azul al romperlo.
  hitmarker(head, kill, shield = false, broke = false) {
    this.hitT = kill ? 0.4 : broke ? 0.32 : 0.18;
    this.hitEl.className = kill ? 'kill' : broke ? 'break' : shield ? 'shield' : head ? 'head' : '';
  }

  // Daño al jugador. Si el escudo lo encaja todo, el borde de la pantalla
  // destella en azul en vez de en rojo; la barra de escudo parpadea y, al
  // agotarse, late y avisa.
  hurt(amount, angle, absorbed = 0, broke = false, toHealth = amount) {
    if (toHealth > 0) this.vigT = Math.min(1, this.vigT + 0.35 + toHealth * 0.02);
    if (absorbed > 0) {
      this.shVigT = Math.min(1, this.shVigT + 0.3 + absorbed * 0.02);
      this.shHitT = 0.22;
    }
    if (broke) { this.shVigT = 1; this.shBreakT = 1.2; this.shUpT = 0; this.toast('Escudo roto'); }
    if (angle !== null) { this.dirT = 1; this.dirAngle = angle; }
  }

  // El jugador recarga su escudo con una célula: la barra late.
  shieldUp() { this.shUpT = 0.7; this.shBreakT = 0; }

  // Último rival dañado por el jugador: sus barras se muestran sobre él ~2 s.
  enemy(actor) {
    this.enemyRef = actor;
    this.enemyT = actor.alive ? 2 : 0.6;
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
    // Las filas se conservan durante toda la partida: actualizar datos no rompe
    // el arrastre nativo, el foco del teclado ni los destinos de los eventos.
    inv.slots.forEach((s, i) => {
      const row = this.bagSlotEls[i], img = row.children[1], title = row.children[2].children[0], info = row.children[2].children[1];
      row.classList.toggle('on', i === inv.selected);
      row.classList.toggle('empty', !s);
      row.draggable = !!s;
      row.style.setProperty('--c', s ? hex(ITEM_COLOR[s.id]) : 'var(--line)');
      const icon = s && this.icons[s.id];
      if (icon && img.getAttribute('src') !== icon) img.src = icon;
      img.style.visibility = icon ? 'visible' : 'hidden';
      title.textContent = s ? s.def.name : 'Vacío';
      title.classList.toggle('none', !s);
      row.setAttribute('aria-label', `Hueco ${i + 1}: ${s ? s.def.name : 'vacío'}${i === inv.selected ? ', equipado' : ''}`);
      if (!s) { info.textContent = 'Destino disponible'; return; }
      const detail = s.type === 'weapon'
        ? `${s.mag} / ${s.def.mag} · munición ${AMMO[s.def.ammo].name.toLowerCase()} · daño ${s.def.dmg}${s.def.pellets > 1 ? ' × ' + s.def.pellets : ''}`
        : `×${s.count} · +${s.def.amount} ${s.def.stat === 'shield' ? 'escudo' : 'integridad'} en ${s.def.time} s`;
      info.textContent = detail;
    });
    for (const type of Object.keys(AMMO)) this.bagAmmoEls[type].textContent = inv.ammo[type];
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
    // Energía: la barra parpadea en rojo mientras el reactor está sobrecalentado.
    const stam = Math.round(p.stam.value);
    if (this.last.stam !== stam) { this.last.stam = stam; this.stamEl.style.width = stam + '%'; }
    this.toggle(this.stamEl.parentElement, 'out', p.stam.exhausted);
    this.toggle(this.stamEl.parentElement, 'full', stam >= 100);

    // Munición y objeto en la mano
    if (p.buildType) { this.set('ammomag', p.mats); this.set('ammores', 'placas'); this.set('weaponname', 'Emisor de placas'); }
    else if (w) { this.set('ammomag', w.mag); this.set('ammores', '/ ' + p.inv.ammo[w.def.ammo]); this.set('weaponname', w.def.name); }
    else if (cur) { this.set('ammomag', '×' + cur.count); this.set('ammores', 'clic: usar'); this.set('weaponname', cur.def.name); }
    else { this.set('ammomag', '–'); this.set('ammores', ''); this.set('weaponname', 'Manos vacías'); }
    this.toggle($('ammo'), 'empty', !!w && !p.buildType && w.mag === 0);
    this.drawInventory(p);
    this.toggle(this.bagEl, 'hidden', !(g.inventoryOpen && p.alive));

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
    this.toggle(this.cross, 'hidden', g.inventoryOpen || p.scoped || p.flying || !!p.drop);
    this.toggle(this.scopeEl, 'hidden', g.inventoryOpen || !p.scoped);
    const pxPerDeg = innerHeight / g.camera.fov;
    // Agachado y firme: trazos más cortos, juntos y de otro color.
    const firm = !!p.braced && !!w && !p.buildType;
    this.toggle(this.cross, 'braced', firm);
    this.cross.style.setProperty('--gap', ((firm ? 2.5 : 4) + p.spread * pxPerDeg).toFixed(1) + 'px');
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

    // Lanzamiento: altura sobre lo que hay debajo y aviso del propulsor
    this.toggle(this.dropEl, 'hidden', !p.drop);
    if (p.drop) {
      const h = Math.max(0, Math.round(p.drop.height));
      this.set('dropinfo', p.drop.phase === 'brake' ? `PROPULSOR · altura ${h} m`
        : `altura ${h} m · ${Math.round(-p.body.vy)} m/s · frena a ${Math.round(brakeHeight(p.body.vy))} m`);
    }

    // Daño
    this.vigT = Math.max(0, this.vigT - dt * 1.4);
    const low = p.alive && p.health <= 30 ? 0.25 + 0.1 * Math.sin(performance.now() * 0.006) : 0;
    this.vig.style.opacity = Math.max(this.vigT, low);
    this.shVigT = Math.max(0, this.shVigT - dt * 2.2);
    this.shieldVig.style.opacity = this.shVigT * 0.8;
    this.shHitT = Math.max(0, this.shHitT - dt);
    this.shBreakT = Math.max(0, this.shBreakT - dt);
    this.shUpT = Math.max(0, this.shUpT - dt);
    this.toggle(this.shieldBar, 'hit', this.shHitT > 0);
    this.toggle(this.shieldBar, 'broken', this.shBreakT > 0);
    this.toggle(this.shieldBar, 'charge', this.shUpT > 0);
    this.toggle(this.shieldBar, 'empty', p.shield <= 0);
    this.drawEnemy(dt);
    this.dirT = Math.max(0, this.dirT - dt * 1.2);
    this.dmgDir.style.opacity = this.dirT;
    if (this.dirT > 0) this.dmgDir.style.transform = `rotate(${this.dirAngle}rad)`;

    this.toastT = Math.max(0, this.toastT - dt);
    this.toastEl.style.opacity = Math.min(1, this.toastT * 2);

    // Tormenta
    const z = g.zone, out = p.alive && !p.flying && !p.drop && z.outside(p.body.x, p.body.z);
    this.toggle($('zonewarn'), 'on', out);
    this.storm.style.opacity = (g.stormK || 0) * 0.55;
    this.toggle($('zoneinfo'), 'closing', z.closing);
    this.set('zonelabel', z.done ? 'Tormenta cerrada' : z.closing ? 'La tormenta avanza' : g.dropping ? 'Tormenta en espera' : 'Avanza en');
    const s = Math.max(0, Math.ceil(z.timer));
    this.set('zonetime', z.done ? '' : Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'));

    this.drawMap();
  }

  // Barras de escudo e integridad sobre el último rival dañado. Siguen su cabeza
  // en pantalla y solo tocan el DOM cuando cambia algún valor.
  drawEnemy(dt) {
    const el = this.enemyEl, a = this.enemyRef;
    if (!a || this.enemyT <= 0) {
      if (a) { this.enemyRef = null; el.style.opacity = 0; }
      return;
    }
    if (!a.alive) this.enemyT = Math.min(this.enemyT, 0.6);
    this.enemyT -= dt;
    const b = a.body, s = this.game.fx.toScreen(b.x, b.y + b.h + 0.42, b.z);
    if (s.z > 1 || this.enemyT <= 0) { el.style.opacity = 0; return; }
    el.style.opacity = Math.min(1, this.enemyT * 4);
    el.style.left = ((s.x * 0.5 + 0.5) * innerWidth).toFixed(1) + 'px';
    el.style.top = ((-s.y * 0.5 + 0.5) * innerHeight).toFixed(1) + 'px';
    // Las máquinas sin bando tienen menos integridad: la barra va en proporción a la suya.
    const sh = Math.round(Math.max(0, Math.min(100, a.shield))), hp = Math.round(Math.max(0, Math.min(100, a.health * 100 / (a.maxHealth || 100))));
    if (this.last.enemySh !== sh) { this.last.enemySh = sh; this.enemyShield.style.width = sh + '%'; }
    if (this.last.enemyHp !== hp) { this.last.enemyHp = hp; this.enemyHealth.style.width = hp + '%'; }
    this.toggle(el, 'bare', sh <= 0);
    this.toggle(el, 'low', hp <= 30);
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
    // Máquinas sin bando cercanas: rombo hueco (dron) o punto rojo (sabueso).
    for (const n of g.npcs || []) {
      if (!n.alive) continue;
      const dx = n.body.x - p.body.x, dz = n.body.z - p.body.z;
      if (dx * dx + dz * dz > NPC_MARK * NPC_MARK) continue;
      const mx = (n.body.x + ARENA) * k, my = (n.body.z + ARENA) * k;
      c.beginPath();
      if (n.kind === 'drone') {
        c.moveTo(mx, my - 3.2); c.lineTo(mx + 3.2, my); c.lineTo(mx, my + 3.2); c.lineTo(mx - 3.2, my); c.closePath();
        c.strokeStyle = '#ff4d6d'; c.lineWidth = 1.3; c.stroke();
      } else {
        c.arc(mx, my, 2, 0, Math.PI * 2);
        c.fillStyle = '#ff5a4d'; c.fill();
        c.strokeStyle = '#2a0f10'; c.lineWidth = 0.8; c.stroke();
      }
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
