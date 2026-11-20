// Teclado y ratón. `pressed` / `mousePressed` solo duran un fotograma.
const GAME_KEYS = new Set([
  'KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space', 'ShiftLeft', 'KeyC', 'ControlLeft', 'KeyR', 'KeyE',
  'KeyQ', 'KeyF', 'KeyZ', 'KeyG', 'KeyP', 'Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Tab',
]);

// La entrada sin aceleración evita los saltos que puede producir el cursor
// del sistema al recentrarse. Algunos navegadores solo admiten captura normal.
export async function requestGamePointerLock(target) {
  try {
    await target.requestPointerLock({ unadjustedMovement: true });
  } catch (error) {
    if (error.name !== 'NotSupportedError') throw error;
    await target.requestPointerLock();
  }
}

export class Input {
  constructor() {
    this.keys = new Set();
    this.pressed = new Set();
    this.mouse = [false, false, false];
    this.mousePressed = [false, false, false];
    this.dx = 0;
    this.dy = 0;
    this.wheel = 0;
    this.enabled = false; // solo durante la partida
    this.gameplayBlocked = false; // el inventario usa el cursor, no los controles del personaje
    this.locked = false;  // puntero capturado
    this.freeLook = false; // modo de pruebas sin captura de puntero
    this.skipMotion = false;
    this.screenPosition = null;

    addEventListener('keydown', (e) => {
      if (!this.enabled || this.gameplayBlocked) return;
      if (GAME_KEYS.has(e.code)) e.preventDefault();
      if (e.repeat) return;
      this.keys.add(e.code);
      this.pressed.add(e.code);
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('mousedown', (e) => {
      if (!this.enabled || this.gameplayBlocked || !(this.locked || this.freeLook) || e.button > 2) return;
      this.mouse[e.button] = true;
      this.mousePressed[e.button] = true;
    });
    addEventListener('mouseup', (e) => {
      if (e.button <= 2) this.mouse[e.button] = false;
    });
    addEventListener('mousemove', (e) => {
      if (!this.enabled || this.gameplayBlocked || !(this.locked || this.freeLook)) return;
      const dx = e.movementX, dy = e.movementY;
      if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;

      // Bajo Pointer Lock las coordenadas de pantalla deben ser constantes.
      // Un cambio absoluto es una transición/recentrado, no movimiento relativo
      // del jugador. No limitar los deltas válidos: también se permiten giros rápidos.
      let repositioned = false;
      if (this.locked && Number.isFinite(e.screenX) && Number.isFinite(e.screenY)) {
        const previous = this.screenPosition;
        repositioned = previous !== null && (previous.x !== e.screenX || previous.y !== e.screenY);
        this.screenPosition = { x: e.screenX, y: e.screenY };
      }
      if (this.skipMotion || repositioned) {
        this.skipMotion = false;
        return;
      }
      this.dx += dx;
      this.dy += dy;
    });
    addEventListener('wheel', (e) => {
      if (this.enabled && !this.gameplayBlocked) this.wheel += Math.sign(e.deltaY);
    }, { passive: true });
    addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('blur', () => this.clear());
  }

  down(code) { return this.keys.has(code); }
  hit(code) { return this.pressed.has(code); }

  setGameplayBlocked(blocked) {
    this.gameplayBlocked = !!blocked;
    this.clear(); // ni una tecla mantenida ni el clic de cerrar se arrastran a la partida
  }

  setLocked(locked) {
    if (this.locked === locked) return;
    this.locked = locked;
    this.clear();
  }

  clear() {
    this.keys.clear();
    this.pressed.clear();
    this.mouse.fill(false);
    this.mousePressed.fill(false);
    this.dx = this.dy = this.wheel = 0;
    this.screenPosition = null;
    this.skipMotion = this.locked;
  }

  endFrame() {
    this.pressed.clear();
    this.mousePressed.fill(false);
    this.dx = this.dy = this.wheel = 0;
  }
}
