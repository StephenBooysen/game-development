// Fuel: burning it while you drive, warnings, roadside assistance when you run dry, and the
// fill-up at the pump (step out, hold SPACE to pump, ENTER to pay, take the receipt, drive off).
// Shared by the canyon and the open road; pure game logic, the modes do the cameras.
import { fuelFlow } from './physics.js';

export const LOW = 0.2, CRITICAL = 0.08;
const PRICE = { 'REGULAR 91': 1.69, 'PREMIUM 95': 1.89, 'SUPER 98': 2.09, 'RACE FUEL 102': 3.49, DIESEL: 1.79 };
const FADE = 0.45;            // seconds to fade out (or in) when stepping out of / back into the car
const FILL_SECS = 6.5;        // a full tank from empty, at full flow
const ROADSIDE_SHARE = 0.25;  // roadside assistance brings a quarter of a tank

// Burn fuel for one frame. Returns 'low' | 'critical' | 'empty' when a warning level is crossed.
export function useFuel(game, car, rpm, throttle, dt) {
  if (game.fuel <= 0) return null;
  const f0 = game.fuel / car.tank;
  game.fuel = Math.max(0, game.fuel - fuelFlow(car, rpm, throttle) * dt);
  const f1 = game.fuel / car.tank;
  if (f1 <= 0) return 'empty';
  if (f0 > CRITICAL && f1 <= CRITICAL) return 'critical';
  if (f0 > LOW && f1 <= LOW) return 'low';
  return null;
}

// Out of fuel and stopped: a breakdown truck tops you up with enough to reach a station.
export function roadside(game, car) {
  const litres = Math.round(car.tank * ROADSIDE_SHARE);
  const fee = 95 + Math.round(litres * (PRICE[car.grade] ?? 2) * 1.5);
  game.fuel = litres;
  game.spent += fee;
  return { litres, fee };
}

export class Pump {
  // name: the station's name; priceAdj: added to the grade's price per litre
  constructor({ car, game, sound, name = 'GAS', priceAdj = 0 }) {
    Object.assign(this, { car, game, sound, name });
    this.grade = car.grade;
    this.price = Math.max(0.99, (PRICE[car.grade] ?? 1.89) + priceAdj);
    this.phase = 'out'; // out -> pump -> paid -> in -> done
    this.t = 0;
    this.litres = 0;
    this.flow = 0;
    this.full = false;
    this.ticks = 0;
    this.cost = 0;
    this.startFill = game.fuel / car.tank;
  }

  get sale() { return this.litres * this.price; }
  get maxFlow() { return this.car.tank / FILL_SECS; }
  // Is the camera outside the car (at the pump)? It switches in the middle of each fade.
  get outside() {
    return this.phase === 'pump' || this.phase === 'paid' || (this.phase === 'out' && this.t >= FADE) || (this.phase === 'in' && this.t < FADE);
  }
  get fade() {
    if (this.phase !== 'out' && this.phase !== 'in') return 0;
    return this.t < FADE ? this.t / FADE : Math.max(0, 1 - (this.t - FADE) / FADE);
  }
  get engineOn() { return this.phase === 'in' && this.t >= FADE * 0.6; }
  get done() { return this.phase === 'done'; }

  update(dt, hold) {
    const { car, game, sound } = this;
    this.t += dt;
    if (this.phase !== 'pump') {
      if (this.phase === 'out' && this.t >= FADE * 2) { this.phase = 'pump'; this.t = 0; }
      else if (this.phase === 'in' && this.t >= FADE * 2) { this.phase = 'done'; this.t = 0; }
      else if (this.phase === 'paid' && this.t > 6) this.leave();
      this.flow = 0;
      sound.pump(0);
      return;
    }
    // squeeze the nozzle: the flow spins up, and slows for the last few litres like a real pump
    const room = car.tank - game.fuel;
    const want = hold && !this.full && room > 0.005;
    const target = want ? this.maxFlow * (room < car.tank * 0.06 ? 0.35 : 1) : 0;
    this.flow += (target - this.flow) * Math.min(1, dt * (want ? 6 : 12));
    if (this.flow < 0.01 && !want) this.flow = 0;
    const add = Math.min(room, this.flow * dt);
    game.fuel += add;
    this.litres += add;
    sound.pump(this.flow / this.maxFlow);
    if (Math.floor(this.litres) > this.ticks) { this.ticks = Math.floor(this.litres); sound.tick(); }
    if (!this.full && room - add <= 0.005 && this.litres > 0) {
      this.full = true;
      this.flow = 0;
      game.fuel = car.tank;
      sound.pump(0);
      sound.clunk();
    }
  }

  // ENTER: pay for what's in the tank (or just leave if you didn't pump), then drive off.
  pay() {
    if (this.phase === 'pump') {
      this.phase = 'paid';
      this.t = 0;
      this.flow = 0;
      this.sound.pump(0);
      this.cost = Math.round(this.sale * 100) / 100;
      this.game.spent += this.cost;
      if (this.litres > 0.05) this.sound.kaching();
      else this.leave();
    } else if (this.phase === 'paid') this.leave();
  }

  leave() {
    this.phase = 'in';
    this.t = 0;
    this.sound.pump(0);
    this.sound.starter();
  }

  hud() {
    return {
      phase: this.phase, t: this.t, outside: this.outside, fade: this.fade, name: this.name,
      grade: this.grade, price: this.price, litres: this.litres, sale: this.sale, cost: this.cost,
      fill: this.game.fuel / this.car.tank, startFill: this.startFill, full: this.full,
      pumping: this.flow > 0.05, flow: this.flow / this.maxFlow, car: this.car.name, tank: this.car.tank, spent: this.game.spent,
    };
  }
}
