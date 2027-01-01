// The parts every transport partner shares: checking a load, dates, bookings and money.
// A partner extends CarrierBase in its own carrier.js with its own rules and prices.
// Prices, space and booking numbers are always worked out here in code, never by the
// language model.
import { CITIES, kmBetween } from "./cities.js";
import { DETAILS, detailErrors } from "./contact.js";
import { Database } from "./database.js";

/** The kinds of goods an agent (or a person, in the form) sorts a load into. */
export const GOODS_CLASSES = {
  general: "General goods",
  fragile: "Fragile goods",
  packaged_food: "Packaged food",
  perishable: "Fresh or chilled goods",
  medicine: "Medicines",
  battery: "Batteries",
  chemical: "Chemicals, paint, perfume or acids",
  explosive: "Firecrackers or explosives",
  fuel: "Fuel or other flammable liquids",
  gas_cylinder: "Gas cylinders or aerosols",
  alcohol: "Alcohol",
  valuables: "Gold, jewellery or cash",
  live_animals: "Live animals",
  weapons: "Weapons or ammunition",
};

const DAY_MS = 86400000;

export class CarrierBase {
  static STORE_KEY = "bookings";

  constructor(now = () => new Date()) {
    this.now = now;
    this.bookedKg = {};
    this.spaceReadAt = 0;
  }

  // --- A partner overrides these ------------------------------------------------------
  /** {name, prefix, summary, minKg, maxKg, runsOn: [0-6], freeByWeekday: [Sun..Sat], refuses: {class: reason}, asks: [{field, question, answers: {yes, no}, exampleAnswer}] } Each ask is a yes or no question: answers gives clearer words than Yes and No, and exampleAnswer fills in a form. */
  get profile() { throw new Error("A partner must define its profile."); }
  /** Refuse a route: return a reason, or "". */
  routeProblem() { return ""; }
  /** Return {list, floor, breakdown, start, perKg, least} in rupees. list = start + perKg x kg, rounded up to 50, at least `least`. */
  price() { throw new Error("A partner must define its prices."); }
  /** Return {days, by} from pickup to delivery. */
  transit() { throw new Error("A partner must define its delivery times."); }

  // --- Dates, in India ----------------------------------------------------------------
  today() {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(this.now());
  }
  static addDays(iso, days) {
    return new Date(Date.parse(`${iso}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
  }
  static weekday(iso) {
    return new Date(`${iso}T00:00:00Z`).getUTCDay();
  }
  static dayLabel(iso) {
    return new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" }).format(new Date(`${iso}T00:00:00Z`));
  }
  static rupees(amount) {
    return `₹${Math.round(amount).toLocaleString("en-IN")}`;
  }
  static up50(amount) {
    return Math.ceil(amount / 50) * 50;
  }

  // --- Space --------------------------------------------------------------------------
  // Staff choose, on the booking desk, whether bookings use up space. It starts off, so the
  // demo can be repeated. The database checks the space again when a booking is saved.
  freeKg(iso) {
    return Math.max(0, (this.profile.freeByWeekday[CarrierBase.weekday(iso)] || 0) - (this.bookedKg[iso] || 0));
  }
  /** Read how much is booked on each day. Call it before a price: it asks at most every 15 seconds. */
  async refreshSpace() {
    if (!Database.ready || Date.now() - this.spaceReadAt < 15000) {
      return;
    }
    this.spaceReadAt = Date.now();
    try {
      const days = await Database.rows("rpc/booked_space", `company=${Database.company}`, { visitor: true, wait: 4000 });
      this.bookedKg = Object.fromEntries(days.map(({ day, kg }) => [day, Number(kg)]));
    } catch {
      // Without an answer, keep the space last read.
    }
  }
  /** Bookings open 30 days ahead: the last day in that time on which this partner runs. */
  lastPickup() {
    let iso = CarrierBase.addDays(this.today(), 30);
    while (!this.profile.runsOn.includes(CarrierBase.weekday(iso))) {
      iso = CarrierBase.addDays(iso, -1);
    }
    return iso;
  }
  tooFarAhead() {
    return this.refuse(`We take bookings up to 30 days ahead. The last pickup day is ${CarrierBase.dayLabel(this.lastPickup())}.`);
  }
  /** The next days this partner runs, with the space left on each. */
  schedule(count = 6) {
    const days = [];
    for (let i = 1; days.length < count && i < 30; i += 1) {
      const iso = CarrierBase.addDays(this.today(), i);
      if (this.profile.runsOn.includes(CarrierBase.weekday(iso))) {
        days.push({ date: iso, label: CarrierBase.dayLabel(iso), freeKg: this.freeKg(iso) });
      }
    }
    return days;
  }

  /** What this partner offers. Never includes its lowest prices or anyone's booking. */
  info() {
    const p = this.profile;
    const cannot = {};
    for (const [key, reason] of Object.entries(p.refuses)) {
      cannot[GOODS_CLASSES[key]] = reason;
    }
    return {
      carrier: p.name,
      service: p.summary,
      today: this.today(),
      cities: CITIES,
      weightKg: { least: p.minKg, most: p.maxKg },
      nextPickups: this.schedule(),
      lastPickup: this.lastPickup(),
      asksEveryShipper: p.asks,
      cannotCarry: cannot,
      pricing: p.pricing,
      payment: "Paid to the driver at pickup. Nothing is charged online.",
      demo: "Demo company. Bookings are simulated and no truck is sent.",
    };
  }

  // --- Quotes -------------------------------------------------------------------------
  /** The checks that do not depend on a day. Returns a refusal, or null. */
  checkLoad(load) {
    const p = this.profile;
    if (!CITIES.includes(load.from) || !CITIES.includes(load.to)) {
      return this.refuse(`${p.name} covers ${CITIES.join(", ")}.`);
    }
    if (load.from === load.to) {
      return this.refuse("Pickup and delivery are in the same city.");
    }
    if (!Object.hasOwn(GOODS_CLASSES, load.goodsClass)) {
      return this.refuse("Say what kind of goods these are.", { needs: ["What are you sending?"] });
    }
    if (Object.hasOwn(p.refuses, load.goodsClass)) {
      return this.refuse(`${p.name} cannot carry this. ${p.refuses[load.goodsClass]}`);
    }
    if (!(Number(load.weightKg) >= p.minKg)) {
      return this.refuse(`${p.name} carries loads from ${p.minKg} kg.`);
    }
    const route = this.routeProblem(load, kmBetween(load.from, load.to));
    return route ? this.refuse(route) : null;
  }

  refuse(reason, more = {}) {
    return { ok: false, carrier: this.profile.name, reason, ...more };
  }

  missingAnswers(load) {
    return this.profile.asks.filter((ask) => typeof load[ask.field] !== "boolean").map((ask) => ask.question);
  }

  static isDate(value) {
    return /^\d{4}-\d{2}-\d{2}$/.test(String(value || "")) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
  }

  /** Delivery day for a pickup day. It never lands on a day this partner does not run. */
  deliveryFor(load, km, date) {
    const { days, by } = this.transit(load, km);
    let iso = CarrierBase.addDays(date, days);
    while (!this.profile.runsOn.includes(CarrierBase.weekday(iso))) {
      iso = CarrierBase.addDays(iso, 1);
    }
    return { iso, label: `${CarrierBase.dayLabel(iso)}, ${by}` };
  }

  /**
   * List what this partner could do for a load between two dates, for someone planning
   * around a deadline: each pickup day, how much of the load fits and what that part
   * costs. A planner can then split a load, or move a date.
   */
  options(load) {
    const p = this.profile;
    const refusal = this.checkLoad(load);
    if (refusal) {
      return refusal;
    }
    const needs = this.missingAnswers(load);
    if (needs.length) {
      return this.refuse("Options need one more answer from the shipper.", { needs });
    }
    if (!CarrierBase.isDate(load.latestDelivery) || (load.earliestPickup && !CarrierBase.isDate(load.earliestPickup))) {
      return this.refuse("Give the latest delivery day.", { needs: ["When must it arrive?"] });
    }
    const km = kmBetween(load.from, load.to);
    const total = Number(load.weightKg);
    const tomorrow = CarrierBase.addDays(this.today(), 1);
    const start = load.earliestPickup > tomorrow ? load.earliestPickup : tomorrow;
    if (start > this.lastPickup()) {
      return this.tooFarAhead();
    }
    const rate = this.price(load, km);
    const inTime = [];
    const later = [];
    for (let i = 0; i < 21 && inTime.length < 6 && later.length < 2; i += 1) {
      const date = CarrierBase.addDays(start, i);
      if (date > this.lastPickup()) {
        break;
      }
      const kg = Math.min(total, p.maxKg, this.freeKg(date));
      if (!p.runsOn.includes(CarrierBase.weekday(date)) || kg < p.minKg) {
        continue;
      }
      const delivery = this.deliveryFor(load, km, date);
      const { list } = this.price({ ...load, weightKg: kg, volumeM3: (Number(load.volumeM3) || 0) * (kg / total) }, km);
      const option = {
        pickupDate: date, pickup: CarrierBase.dayLabel(date), deliverDate: delivery.iso, delivery: delivery.label,
        canTakeKg: kg, takesWholeLoad: kg === total, price: list, priceText: CarrierBase.rupees(list),
      };
      (delivery.iso <= load.latestDelivery ? inTime : later).push(option);
    }
    return {
      ok: true, carrier: p.name, route: `${load.from} to ${load.to}`, askedKg: total,
      wholeLoadInTime: inTime.some((option) => option.takesWholeLoad),
      costOfAnyPart: {
        startingCharge: Number(rate.start.toFixed(2)), pricePerKg: Number(rate.perKg.toFixed(4)), leastPrice: rate.least, smallestPartKg: p.minKg,
        how: "Starting charge plus price per kg, rounded up to the next 50 rupees.",
      },
      inTime,
      ...(inTime.some((option) => option.takesWholeLoad) ? {} : { afterTheDeadline: later }),
      note: "To take a different weight on one of these days, ask for a quote with that weight. Nothing is reserved until it is booked.",
    };
  }

  /**
   * Price a load. Refuses with {ok: false, reason}; when an answer is missing it also
   * returns `needs`, the questions to put to the shipper.
   */
  quote(load) {
    const p = this.profile;
    const refuse = this.refuse.bind(this);
    const refusal = this.checkLoad(load);
    if (refusal) {
      return refusal;
    }
    const kg = Number(load.weightKg);
    if (kg > p.maxKg) {
      return refuse(`${p.name} carries up to ${p.maxKg.toLocaleString("en-IN")} kg on one truck.`, { canTakeKg: p.maxKg });
    }
    const km = kmBetween(load.from, load.to);
    const date = String(load.pickupDate || "");
    if (!CarrierBase.isDate(date)) {
      return refuse("Give a pickup date.", { needs: ["Which day should we pick up?"] });
    }
    if (date <= this.today()) {
      return refuse(`The earliest pickup is ${this.schedule(1)[0].label}.`, { nextPickups: this.schedule(3) });
    }
    if (date > this.lastPickup()) {
      return this.tooFarAhead();
    }
    if (!p.runsOn.includes(CarrierBase.weekday(date))) {
      return refuse(`We do not pick up on ${CarrierBase.dayLabel(date)}.`, { nextPickups: this.schedule(3) });
    }
    const needs = this.missingAnswers(load);
    if (needs.length) {
      return refuse("A price needs one more answer from the shipper.", { needs });
    }
    const free = this.freeKg(date);
    if (kg > free) {
      return refuse(`Only ${free.toLocaleString("en-IN")} kg is free on ${CarrierBase.dayLabel(date)}.`, { canTakeKg: free, nextPickups: this.schedule(4) });
    }
    const { list, floor, breakdown } = this.price(load, km);
    const delivery = this.deliveryFor(load, km, date);
    const target = Number(load.targetPrice) || 0;
    let price = list;
    let answer = "";
    if (target > 0 && target < list) {
      if (floor >= list) {
        answer = "Our prices are fixed, so this is the price.";
      } else if (target >= floor) {
        price = Math.round(target);
        answer = "Agreed at your price.";
      } else {
        price = floor;
        answer = "We cannot go that low. This is our best price.";
      }
    }
    return {
      ok: true,
      carrier: p.name,
      route: `${load.from} to ${load.to}`,
      goods: load.goods,
      weightKg: kg,
      price,
      priceText: CarrierBase.rupees(price),
      listPriceText: CarrierBase.rupees(list),
      ...(answer ? { answerToYourPrice: answer } : {}),
      breakdown,
      pickupDate: date,
      pickup: CarrierBase.dayLabel(date),
      deliverDate: delivery.iso,
      delivery: delivery.label,
      goodUntil: "the end of today",
    };
  }

  // --- Bookings -----------------------------------------------------------------------
  static DETAILS = DETAILS;

  detailErrors(details) {
    return detailErrors(details);
  }

  /** Check a booking without making it: the load is priced again and must still match. */
  checkBooking(load) {
    const agreed = Math.round(Number(load.agreedPrice));
    const quote = this.quote({ ...load, targetPrice: agreed });
    if (!quote.ok) {
      return quote;
    }
    if (quote.price !== agreed) {
      return { ok: false, carrier: this.profile.name, reason: `The price for this load is ${quote.priceText}, not ${CarrierBase.rupees(agreed)}. Ask the shipper whether to go ahead at that price.` };
    }
    return quote;
  }

  /** Save a booking in the company's database. When that does not answer, this browser keeps it. */
  async book(load, details, via = "") {
    const check = this.checkBooking(load);
    if (!check.ok) {
      return check;
    }
    const errors = this.detailErrors(details);
    if (Object.keys(errors).length) {
      return { ok: false, reason: Object.values(errors)[0], errors };
    }
    const booking = {
      reference: this.newReference(),
      route: check.route, goods: check.goods, weightKg: check.weightKg,
      price: check.price, pickupDate: check.pickupDate, deliverDate: check.deliverDate, delivery: check.delivery,
      bookedOn: this.today(), via,
      contact: {
        name: details.contactName.trim(), phone: details.phone.trim(),
        pickupAddress: details.pickupAddress.trim(), dropAddress: details.dropAddress.trim(),
      },
    };
    const problem = await this.store(booking);
    if (problem) {
      this.spaceReadAt = 0;
      return { ok: false, carrier: this.profile.name, reason: `${problem} Nothing was booked.` };
    }
    this.save([booking, ...this.bookings()]);
    return { ...CarrierBase.receipt(booking, this.profile.name), ...(booking.onlyHere ? { keptOnlyInThisBrowser: true } : {}) };
  }

  /** Returns "" when the booking can stand, or the database's reason for refusing it. */
  async store(booking) {
    const { contact } = booking;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        await Database.add(`${Database.company}_bookings`, {
          reference: booking.reference, route: booking.route, goods: booking.goods, weight_kg: Math.round(booking.weightKg), price: booking.price,
          pickup_date: booking.pickupDate, deliver_date: booking.deliverDate, delivery: booking.delivery, via: booking.via,
          contact_name: contact.name, phone: contact.phone, pickup_address: contact.pickupAddress, drop_address: contact.dropAddress,
        }, { visitor: true });
        return "";
      } catch (error) {
        if (error.code === "23505") {
          booking.reference = this.newReference(); // Someone else has that number.
        } else if (error.code === "P0001") {
          return error.message;
        } else if (error.code === "offline") {
          booking.onlyHere = Database.ready;
          return "";
        } else {
          return "Our booking system could not accept this booking.";
        }
      }
    }
    return "Our booking system could not find a free booking number. Try again.";
  }

  /** The booking without the shipper's own details, safe to give to another site's agent. */
  static receipt(booking, carrier) {
    return {
      ok: true, carrier, bookingNumber: booking.reference, route: booking.route, goods: booking.goods, weightKg: booking.weightKg,
      priceText: CarrierBase.rupees(booking.price), pickup: CarrierBase.dayLabel(booking.pickupDate), delivery: booking.delivery,
    };
  }

  newReference() {
    const taken = new Set(this.bookings().map((b) => b.reference));
    let reference = "";
    do {
      const number = crypto.getRandomValues(new Uint32Array(1))[0] % 90000 + 10000;
      reference = `${this.profile.prefix}-${number}`;
    } while (taken.has(reference));
    return reference;
  }

  // This browser keeps a copy of the bookings made in it, for the desk's view without an account.
  bookings() {
    try {
      const saved = JSON.parse(globalThis.localStorage?.getItem(CarrierBase.STORE_KEY) || "null");
      return Array.isArray(saved) ? saved : this.memory || [];
    } catch {
      return this.memory || [];
    }
  }
  save(list) {
    this.memory = list;
    try {
      globalThis.localStorage?.setItem(CarrierBase.STORE_KEY, JSON.stringify(list));
    } catch {
      // Storage can be off. The booking then lasts as long as the page.
    }
  }

  // --- What an agent may pass in --------------------------------------------------------
  loadSchema() {
    const p = this.profile;
    const properties = {
      from: { type: "string", enum: CITIES, description: "Pickup city." },
      to: { type: "string", enum: CITIES, description: "Delivery city." },
      goods: { type: "string", minLength: 2, maxLength: 80, description: "The goods in the shipper's own words." },
      goodsClass: { type: "string", enum: Object.keys(GOODS_CLASSES), description: "The kind of goods, judged by what they really are, not by the words used. Perfume, paint and nail polish remover are chemical. Inverter, car and power-bank batteries are battery. Glass and ceramics are fragile. When unsure between two, ask." },
      weightKg: { type: "number", minimum: 1, maximum: 30000, description: "Total weight in kilograms." },
      pickupDate: { type: "string", format: "date", description: "Pickup day, YYYY-MM-DD." },
      volumeM3: { type: "number", minimum: 0, maximum: 60, description: "Total volume in cubic metres, if the shipper gave box sizes. 10 boxes of 60 x 40 x 40 cm are 0.96." },
    };
    for (const ask of p.asks) {
      properties[ask.field] = { type: "boolean", description: `${ask.question} Pass it only when the shipper has said. Never assume.` };
    }
    return properties;
  }
}
