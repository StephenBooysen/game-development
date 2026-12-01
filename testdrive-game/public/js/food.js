// Hunger: you get hungry as you drive, and stop to eat at the diner counter inside a gas station
// shop (step out, pick from the menu with the arrow keys, ENTER to order and eat, pay, drive on).
// Shared by the canyon and the open road; pure game logic, the modes do the cameras.

export const HUNGRY = 0.3, STARVING = 0.1;
export const FULL_SECS = 10 * 60; // a full stomach lasts about ten minutes of driving
const FADE = 0.45;                // seconds to fade out (or in) when stepping out of / back into the car
const LEAVE_SECS = 6;             // the receipt hangs about this long before you drive off anyway

// food: how much of an empty stomach it fills; secs: how long it takes to eat
export const MENU = [
  { id: 'coffee', name: 'COFFEE', price: 2.4, food: 0.06, secs: 2.0 },
  { id: 'donut', name: 'GLAZED DONUT', price: 1.9, food: 0.12, secs: 2.2 },
  { id: 'pie', name: 'APPLE PIE', price: 4.2, food: 0.2, secs: 2.6 },
  { id: 'hotdog', name: 'HOT DOG', price: 4.5, food: 0.25, secs: 3.0 },
  { id: 'burger', name: 'BURGER & FRIES', price: 9.9, food: 0.5, secs: 4.2 },
  { id: 'breakfast', name: 'ALL-DAY BREAKFAST', price: 13.5, food: 0.8, secs: 5.2 },
];

// Get hungrier for one frame of driving. Returns 'hungry' | 'starving' | 'empty' when a level is crossed.
export function useFood(game, dt) {
  if (game.food <= 0) return null;
  const f0 = game.food;
  game.food = Math.max(0, f0 - dt / FULL_SECS);
  const f1 = game.food;
  if (f1 <= 0) return 'empty';
  if (f0 > STARVING && f1 <= STARVING) return 'starving';
  if (f0 > HUNGRY && f1 <= HUNGRY) return 'hungry';
  return null;
}

// What hunger does to the driver. vignette: the view darkening at the edges (0..1);
// wobble: a shaky drift added to the steering; faint: a black-out (0..1) that comes and goes when empty.
export function hungerEffects(food, time) {
  const weak = food < STARVING ? 1 - food / STARVING : 0;
  const wobble = weak * (0.1 * Math.sin(time * 1.3) + 0.06 * Math.sin(time * 3.1 + 1));
  let faint = 0;
  if (food <= 0) {
    const ph = time % 11;
    if (ph < 1.3) faint = Math.sin((ph / 1.3) * Math.PI) * 0.94;
  }
  return { vignette: food < HUNGRY ? Math.min(1, (HUNGRY - food) / HUNGRY) : 0, wobble, faint };
}

export class Diner {
  constructor({ game, sound, name = 'DINER' }) {
    Object.assign(this, { game, sound, name });
    this.phase = 'out'; // out -> menu -> paid -> in -> done
    this.t = 0;
    this.sel = 0;        // menu row; the row after the last dish pays and leaves
    this.eating = null;  // { item, t, bites }
    this.orders = [];
    this.bill = 0;
    this.cost = 0;
    this.note = null;
    this.noteT = 0;
    this.startFood = game.food;
  }

  get rows() { return MENU.length + 1; }
  get outside() {
    return this.phase === 'menu' || this.phase === 'paid' || (this.phase === 'out' && this.t >= FADE) || (this.phase === 'in' && this.t < FADE);
  }
  get fade() {
    if (this.phase !== 'out' && this.phase !== 'in') return 0;
    return this.t < FADE ? this.t / FADE : Math.max(0, 1 - (this.t - FADE) / FADE);
  }
  get engineOn() { return this.phase === 'in' && this.t >= FADE * 0.6; }
  get done() { return this.phase === 'done'; }

  update(dt) {
    this.t += dt;
    this.noteT = Math.max(0, this.noteT - dt);
    if (this.phase === 'out' && this.t >= FADE * 2) { this.phase = 'menu'; this.t = 0; }
    else if (this.phase === 'in' && this.t >= FADE * 2) { this.phase = 'done'; this.t = 0; }
    else if (this.phase === 'paid' && this.t > LEAVE_SECS) this.leave();
    const e = this.eating;
    if (this.phase !== 'menu' || !e) return;
    // each mouthful fills you up a little
    const step = Math.min(dt, e.item.secs - e.t);
    e.t += dt;
    this.game.food = Math.min(1, this.game.food + (e.item.food * step) / e.item.secs);
    if (Math.floor(e.t / 0.55) > e.bites) { e.bites++; this.sound.munch(); }
    if (e.t >= e.item.secs) this.eating = null;
  }

  // UP / DOWN: move through the menu
  move(d) {
    if (this.phase !== 'menu') return;
    this.sel = (this.sel + d + this.rows) % this.rows;
    this.sound.tick();
  }

  // ENTER: order the dish under the cursor (and eat it), or pay and leave; on the receipt, drive on.
  enter() {
    if (this.phase === 'paid') { this.leave(); return; }
    if (this.phase !== 'menu' || this.eating) return;
    if (this.sel === MENU.length) { this.pay(); return; }
    if (this.game.food > 0.97) { this.note = "YOU'RE FULL!"; this.noteT = 1.6; return; }
    const item = MENU[this.sel];
    this.orders.push(item);
    this.bill += item.price;
    this.eating = { item, t: 0, bites: 0 };
    this.sound.bell();
  }

  pay() {
    if (this.bill <= 0) { this.leave(); return; }
    this.phase = 'paid';
    this.t = 0;
    this.cost = Math.round(this.bill * 100) / 100;
    this.game.foodSpent = (this.game.foodSpent || 0) + this.cost;
    this.sound.kaching();
  }

  leave() {
    this.phase = 'in';
    this.t = 0;
    this.eating = null;
    this.sound.starter();
  }

  hud() {
    const e = this.eating;
    // the receipt lists each dish once with how many you had
    const lines = [];
    for (const it of this.orders) {
      const l = lines.find((x) => x.item === it);
      if (l) l.n++; else lines.push({ item: it, n: 1 });
    }
    return {
      phase: this.phase, t: this.t, outside: this.outside, fade: this.fade, name: this.name,
      sel: this.sel, food: this.game.food, startFood: this.startFood, bill: this.bill, cost: this.cost,
      eating: e ? { id: e.item.id, name: e.item.name, f: Math.min(1, e.t / e.item.secs) } : null,
      lines: lines.map((l) => ({ name: l.item.name, n: l.n, price: l.item.price * l.n })),
      note: this.noteT > 0 ? this.note : null, spent: this.game.foodSpent || 0,
    };
  }
}
