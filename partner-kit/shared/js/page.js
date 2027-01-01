// The page a visitor uses. The assistant's actions call the same methods as the buttons.
import { Carrier } from "./carrier.js";
import { CarrierBase, GOODS_CLASSES } from "./carrier-base.js";
import { CITIES } from "./cities.js";

const $ = (selector) => document.querySelector(selector);

class PartnerPage {
  constructor() {
    this.carrier = new Carrier();
    this.lastLoad = null;
    this.lastQuote = null;
  }

  start() {
    const form = $("#quote-form");
    this.fill(form.elements.from, CITIES, "Bengaluru");
    this.fill(form.elements.to, CITIES, "Chennai");
    this.fill(form.elements.goodsClass, Object.entries(GOODS_CLASSES), "general");
    const first = this.carrier.schedule(3)[1].date;
    form.elements.pickupDate.min = CarrierBase.addDays(this.carrier.today(), 1);
    form.elements.pickupDate.max = this.carrier.lastPickup();
    form.elements.pickupDate.value = first;
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      await this.carrier.refreshSpace();
      this.showQuote(this.readForm(form));
    });
    $("#book-form").addEventListener("submit", (event) => {
      event.preventDefault();
      this.submitBooking();
    });
    this.showSchedule();
    this.showRefusals();
    this.carrier.refreshSpace().then(() => this.showSchedule());
  }

  fill(select, options, chosen) {
    for (const option of options) {
      const [value, label] = Array.isArray(option) ? option : [option, option];
      select.append(new Option(label, value, false, value === chosen));
    }
  }

  readForm(form) {
    const load = {};
    for (const field of form.elements) {
      if (!field.name || field.value === "") {
        continue;
      }
      load[field.name] = field.dataset.type === "boolean" ? field.value === "yes"
        : field.type === "number" ? Number(field.value) : field.value;
    }
    return load;
  }

  // --- Used by the form and by the assistant ---------------------------------------------
  quote(load) {
    return this.carrier.quote(load);
  }

  showQuote(load) {
    const quote = this.quote(load);
    const box = $("#quote-result");
    box.hidden = false;
    box.className = quote.ok ? "result" : "result refused";
    box.replaceChildren();
    const add = (tag, text, className = "") => {
      const node = document.createElement(tag);
      node.textContent = text;
      node.className = className;
      box.append(node);
    };
    $("#book-form").hidden = !quote.ok;
    $("#booked").hidden = true;
    if (quote.ok) {
      this.lastLoad = load;
      this.lastQuote = quote;
      add("p", quote.priceText, "price");
      add("p", `${quote.route}. Picked up ${quote.pickup}, delivered ${quote.delivery}.`);
      add("p", quote.breakdown.join(". ") + ".", "quiet");
    } else {
      this.lastLoad = null;
      this.lastQuote = null;
      add("p", quote.reason, "reason");
      for (const question of quote.needs || []) {
        add("p", question);
      }
      if (quote.nextPickups) {
        add("p", `Next pickups: ${quote.nextPickups.map((day) => `${day.label} (${day.freeKg.toLocaleString("en-IN")} kg free)`).join(", ")}.`);
      }
    }
    return quote;
  }

  async submitBooking() {
    const form = $("#book-form");
    const details = Object.fromEntries(new FormData(form));
    const errors = this.carrier.detailErrors(details);
    let first = null;
    for (const field of CarrierBase.DETAILS) {
      const line = $(`#${field.name}-error`);
      line.textContent = errors[field.name] || "";
      line.hidden = !errors[field.name];
      form.elements[field.name].setAttribute("aria-invalid", errors[field.name] ? "true" : "false");
      if (errors[field.name] && !first) {
        first = form.elements[field.name];
      }
    }
    if (first) {
      first.focus();
      return;
    }
    const button = form.querySelector("button[type=submit]");
    button.disabled = true;
    try {
      await this.book({ ...this.lastLoad, agreedPrice: this.lastQuote.price }, details);
    } finally {
      button.disabled = false;
    }
  }

  async book(load, details) {
    const done = await this.carrier.book(load, details, "this website");
    const box = $("#booked");
    box.hidden = false;
    box.className = done.ok ? "booked" : "result refused";
    box.replaceChildren();
    const line = document.createElement("p");
    line.textContent = done.ok
      ? `Booked. Your booking number is ${done.bookingNumber}. We pick up on ${done.pickup} and deliver ${done.delivery}. Pay the driver ${done.priceText} at pickup.${done.keptOnlyInThisBrowser ? " Our booking system isn't answering, so only this browser has a record of it." : ""}`
      : done.reason;
    box.append(line);
    if (done.ok) {
      $("#book-form").hidden = true;
      $("#book-form").reset();
      this.carrier.spaceReadAt = 0;
      this.carrier.refreshSpace().then(() => this.showSchedule());
    }
    return done;
  }

  checkBooking(load, details) {
    const check = this.carrier.checkBooking(load);
    const errors = this.carrier.detailErrors(details);
    return check.ok && Object.keys(errors).length ? { ok: false, reason: Object.values(errors)[0] } : check;
  }

  readState() {
    return { ...this.carrier.info(), latestQuoteOnPage: this.lastQuote, contact: $("#contact").textContent.trim().replace(/\s+/g, " ") };
  }

  // --- The two lists ----------------------------------------------------------------------
  showSchedule() {
    const body = $("#schedule tbody");
    body.replaceChildren();
    for (const day of this.carrier.schedule(6)) {
      const row = body.insertRow();
      const head = document.createElement("th");
      head.scope = "row";
      head.textContent = day.label;
      row.append(head);
      row.insertCell().textContent = `${day.freeKg.toLocaleString("en-IN")} kg`;
    }
  }

  showRefusals() {
    const list = $("#refusals");
    for (const [name, reason] of Object.entries(this.carrier.info().cannotCarry)) {
      const term = document.createElement("dt");
      term.textContent = name;
      const description = document.createElement("dd");
      description.textContent = reason;
      const wrap = document.createElement("div");
      wrap.append(term, description);
      list.append(wrap);
    }
  }
}

export class App {
  static page = null;
}

if (typeof document !== "undefined" && document.querySelector("#quote-form")) {
  App.page = new PartnerPage();
  App.page.start();
}
