// The Delivered page: accounts, asking for a plan, showing plans and keeping bookings.
// The agent's actions (site-actions.js) call the same object as the buttons.
import { CARRY, REFUSE, clearlyRefused } from "./cargo.js";
import { CITIES, PARTNERS } from "./network.js";
import { Planner } from "./planner.js";
import { CONTACT_KEY, cleanDetails, clearErrorsOnInput, detailErrors, showErrors } from "./contact.js";
import { PartnerChoice } from "./partner-choice.js";
import { PartnerSpace } from "./partner-space.js";
import { Database, accountProblem } from "./database.js";

const $ = (selector) => document.querySelector(selector);
const DAY_MS = 86400000;

function node(tag, text = "", className = "") {
  const made = document.createElement(tag);
  made.textContent = text;
  if (className) {
    made.className = className;
  }
  return made;
}

/** A small store in this browser. It works, for this visit only, when storage is off. */
class Store {
  static memory = {};
  static get(key, fallback) {
    try {
      return JSON.parse(localStorage.getItem(`delivered-${key}`)) ?? Store.memory[key] ?? fallback;
    } catch {
      return Store.memory[key] ?? fallback;
    }
  }
  static set(key, value) {
    Store.memory[key] = value;
    try {
      localStorage.setItem(`delivered-${key}`, JSON.stringify(value));
    } catch {
      // The value still lasts until the page closes.
    }
  }
}

class DeliveredPage {
  start() {
    this.fillLists();
    $("#load").value = this.example();
    for (const button of document.querySelectorAll("[data-view]")) {
      button.addEventListener("click", () => this.view(button.dataset.view));
    }
    for (const button of document.querySelectorAll("[data-mode]")) {
      button.addEventListener("click", () => this.mode(button.dataset.mode));
    }
    $("#type-form").addEventListener("submit", (event) => {
      event.preventDefault();
      this.submitText();
    });
    $("#list-form").addEventListener("submit", (event) => {
      event.preventDefault();
      this.submitList();
    });
    $("#list-form").elements.product.addEventListener("change", () => this.checkProduct());
    $("#load").addEventListener("input", () => { $("#type-stop").hidden = true; });
    $("#sign").addEventListener("click", () => (this.account ? this.signOut() : this.signIn()));
    $("#details-form").addEventListener("submit", (event) => {
      event.preventDefault();
      this.submitDetails();
    });
    $("#clear-bookings").addEventListener("click", () => this.clearBookings());
    $("#sign-in form").addEventListener("submit", (event) => {
      event.preventDefault();
      this.submitSignIn();
    });
    $("#sign-cancel").addEventListener("click", () => $("#sign-in").close());
    for (const button of document.querySelectorAll("[data-sign]")) {
      button.addEventListener("click", () => this.signMode(button.dataset.sign));
    }
    $("#save-to-account").addEventListener("click", () => this.signIn("create"));
    window.addEventListener("focus", () => this.syncBookings());
    clearErrorsOnInput($("#details-form"));
    $("#truck-form").addEventListener("submit", (event) => {
      event.preventDefault();
      this.submitTruck();
    });
    $("#truck-cancel").addEventListener("click", () => $("#truck").close());
    $("#details-cancel").addEventListener("click", () => $("#details").close());
    this.choice = new PartnerChoice(PARTNERS);
    this.choice.show();
    this.showAccount();
    this.showBookings();
    this.showSpace();
    this.syncBookings();
  }

  // --- Dates, in India ----------------------------------------------------------------
  static today() {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  }
  static addDays(iso, days) {
    return new Date(Date.parse(`${iso}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
  }
  /** The next Wednesday that is at least two days away, and the Friday after it. */
  static exampleDays() {
    let day = DeliveredPage.addDays(DeliveredPage.today(), 2);
    while (new Date(`${day}T00:00:00Z`).getUTCDay() !== 3) {
      day = DeliveredPage.addDays(day, 1);
    }
    return [day, DeliveredPage.addDays(day, 2)];
  }
  static longDay(iso) {
    return new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" }).format(new Date(`${iso}T00:00:00Z`));
  }

  /** "Thu 7 Jan" in place of "2027-01-07" or "Thursday 2027-01-07", as an agent may write it. */
  static readable(text) {
    const short = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" });
    return String(text).replace(/(?:\b(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*,? +)?\b(\d{4}-\d{2}-\d{2})\b/gi, (all, iso) => {
      const day = new Date(`${iso}T00:00:00Z`);
      return Number.isNaN(day.getTime()) ? all : short.format(day).replace(",", "");
    });
  }

  example() {
    const [ready, by] = DeliveredPage.exampleDays();
    return `I need to move 1,500 kg of auto parts from Bengaluru to Chennai. They're ready on ${DeliveredPage.longDay(ready)} and must arrive by ${DeliveredPage.longDay(by)}. The boxes can be stacked and nothing is fragile. Please collect from our door. Someone in Chennai can receive it until 9 pm.`;
  }

  fillLists() {
    const form = $("#list-form").elements;
    const truck = $("#truck-form").elements;
    for (const name of CARRY) {
      $("#carry-options").append(new Option(name, name));
      truck.product.append(new Option(name, name));
      $("#carry").append(node("li", name));
    }
    for (const item of REFUSE) {
      $("#refuse-options").append(new Option(item.name, item.name));
      const wrap = node("div");
      wrap.append(node("dt", item.name), node("dd", item.why));
      $("#refuse").append(wrap);
    }
    for (const city of CITIES) {
      form.from.append(new Option(city, city, false, city === "Bengaluru"));
      form.to.append(new Option(city, city, false, city === "Chennai"));
      truck.from.append(new Option(city, city, false, city === "Bengaluru"));
      truck.to.append(new Option(city, city, false, city === "Chennai"));
    }
    [form.ready.value, form.by.value] = DeliveredPage.exampleDays();
    form.ready.min = DeliveredPage.addDays(DeliveredPage.today(), 1);
    form.by.min = form.ready.min;
  }

  // --- Views and signing in -----------------------------------------------------------
  view(name) {
    $("#view-ship").hidden = name !== "ship";
    $("#view-bookings").hidden = name !== "bookings";
    for (const button of document.querySelectorAll("[data-view]")) {
      if (button.dataset.view === name) {
        button.setAttribute("aria-current", "page");
      } else {
        button.removeAttribute("aria-current");
      }
    }
    window.scrollTo(0, 0);
  }
  mode(name) {
    $("#type-form").hidden = name !== "type";
    $("#list-form").hidden = name !== "form";
    for (const button of document.querySelectorAll("[data-mode]")) {
      button.setAttribute("aria-pressed", String(button.dataset.mode === name));
    }
  }
  /** Where this browser keeps something for the account signed in, or for a guest. */
  own(key) {
    return Database.session ? `${key}-${Database.session.userId}` : key;
  }
  /** Who is shipping: {name, company, member} or null. A guest is known only to this browser. */
  get account() {
    return this.member ?? Store.get("account", null);
  }
  /** The person signed in with an account, as last read, or null. */
  get member() {
    const { session } = Database;
    return session ? { name: session.email.split("@")[0], company: "", ...Store.get(this.own("member"), {}), member: true } : null;
  }
  /** Show the sign-in box. Resolves true once someone is known, false when they cancel. */
  signIn(mode = "guest") {
    const dialog = $("#sign-in");
    $("#sign-tabs").hidden = !Database.ready;
    this.signMode(mode);
    return new Promise((resolve) => {
      dialog.addEventListener("close", () => resolve(Boolean(this.account)), { once: true });
      dialog.showModal();
    });
  }
  signMode(mode) {
    const words = {
      guest: ["Continue as a guest", "Your bookings list stays in this browser. The companies you book with keep their own copy.", "Continue"],
      enter: ["Sign in", "See your bookings from any device.", "Sign in"],
      create: ["Create an account", "Your bookings are saved to your account. This demo can't email you a new password, so keep yours safe.", "Create account"],
    };
    this.signing = mode;
    const form = $("#sign-in form");
    [$("#sign-title").textContent, $("#sign-lead").textContent, $("#sign-go").textContent] = words[mode];
    for (const button of document.querySelectorAll("[data-sign]")) {
      button.setAttribute("aria-pressed", String(button.dataset.sign === mode));
    }
    for (const label of form.querySelectorAll("[data-for]")) {
      label.hidden = !label.dataset.for.split(" ").includes(mode);
    }
    form.elements.password.autocomplete = mode === "create" ? "new-password" : "current-password";
    $("#sign-stop").hidden = true;
  }
  async submitSignIn() {
    const { name: nameField, company: companyField, email: emailField, password: passwordField } = $("#sign-in form").elements;
    const [name, company, email, password] = [nameField.value.trim(), companyField.value.trim(), emailField.value.trim(), passwordField.value];
    const mode = this.signing;
    let problem = mode !== "enter" && !name ? "Enter your name." : mode === "guest" ? "" : accountProblem(email, password, mode === "create");
    if (!problem && mode === "guest") {
      Store.set("account", { name, company });
    } else if (!problem) {
      $("#sign-go").disabled = true;
      try {
        await (mode === "create" ? this.join(name, company, email, password) : Database.signIn(email, password));
      } catch (error) {
        problem = error.message;
      }
      $("#sign-go").disabled = false;
    }
    $("#sign-stop").textContent = problem;
    $("#sign-stop").hidden = !problem;
    if (!problem) {
      passwordField.value = "";
      $("#sign-in").close();
      this.showAccount();
      this.showBookings();
      this.syncBookings(true);
    }
  }
  /** Create the account and move this browser's bookings into it. */
  async join(name, company, email, password) {
    await Database.createAccount(name, email, password);
    Store.set(this.own("member"), { name, company, unsaved: true });
    Store.set(this.own("bookings"), Store.get("bookings", []).map((item) => ({ ...item, unsaved: true })));
    Store.set("bookings", []);
    Store.set("account", null);
  }
  async signOut() {
    if (Database.session) {
      await this.syncBookings(true);
      if (Store.get(this.own("bookings"), []).some((item) => item.unsaved) && !window.confirm("Some bookings are not saved to your account yet. Sign out and lose them from this list?")) {
        return;
      }
      Store.set(this.own("member"), {});
      Store.set(this.own("bookings"), []);
      await Database.signOut();
    }
    Store.set("account", null);
    Store.memory.account = null;
    this.details = null;
    this.showAccount();
    this.showBookings();
  }
  showAccount() {
    const account = this.account;
    $("#who").textContent = account ? `${account.name}${account.company ? `, ${account.company}` : ""}` : "";
    $("#sign").textContent = account ? "Sign out" : "Sign in";
  }

  // --- Asking for a plan --------------------------------------------------------------
  stop(where, title, text) {
    const box = $(where);
    box.replaceChildren(node("strong", title), node("span", text));
    box.hidden = false;
  }
  submitText() {
    const text = $("#load").value.trim();
    if (!text) {
      this.stop("#type-stop", "Describe your shipment first", "Say what it is, how heavy, where from, where to and by when.");
      return;
    }
    const refused = clearlyRefused(text);
    if (refused) {
      this.stop("#type-stop", `We can't carry ${refused.name.toLowerCase()}`, `${refused.why} Nothing was sent to our partners.`);
      return;
    }
    this.ask(text, "#type-stop");
  }
  checkProduct() {
    const refused = REFUSE.find((item) => item.name === $("#list-form").elements.product.value);
    $("#list-form .go").disabled = Boolean(refused);
    $("#list-stop").hidden = !refused;
    if (refused) {
      this.stop("#list-stop", `We can't carry ${refused.name.toLowerCase()}`, `${refused.why} Choose another product to continue.`);
    }
    return !refused;
  }
  submitList() {
    if (!this.checkProduct()) {
      return;
    }
    const form = $("#list-form").elements;
    if (form.from.value === form.to.value) {
      this.stop("#list-stop", "Pickup and delivery are in the same city", "Choose two different cities.");
      return;
    }
    if (form.by.value <= form.ready.value) {
      this.stop("#list-stop", "The delivery day is too early", "Choose a day after the load is ready.");
      return;
    }
    const last = Object.values(this.lastPickups ?? {}).sort().at(-1);
    if (last && form.ready.value > last) {
      this.stop("#list-stop", "That day is too far ahead", `Our partners take loads that are ready by ${DeliveredPage.longDay(last)}. Choose an earlier day.`);
      return;
    }
    const kg = Number(form.weightKg.value).toLocaleString("en-IN");
    const budget = form.budget.value ? ` My budget is ₹${Number(form.budget.value).toLocaleString("en-IN")}.` : "";
    this.ask(`I need to move ${kg} kg of ${form.product.value.toLowerCase()} from ${form.from.value} to ${form.to.value}. They're ready on ${DeliveredPage.longDay(form.ready.value)} and must arrive by ${DeliveredPage.longDay(form.by.value)}.${budget}`, "#list-stop");
  }
  /**
   * Sign in if needed, note who may be asked, then put the words to the agent in the chat.
   *
   * :param truck: The one truck the shipper picked with "Plan with this", if they did.
   */
  async ask(text, where, truck = null) {
    if (!truck && this.choice.ticked.length === 0) {
      this.stop(where, "No partner is ticked", "Open Choose who we ask, below, and tick at least one.");
      return;
    }
    if (this.agentIsWorking()) {
      this.stop(where, "Our agent is still working on your last request", "Wait for its answer in the chat, then plan this shipment.");
      return;
    }
    $(where).hidden = true;
    $("#truck").close();
    if (!this.account && !(await this.signIn())) {
      return;
    }
    this.choice.allowTicked(truck?.host);
    this.truck = truck && { ...truck, request: text };
    this.clearPlans();
    this.newChat();
    this.say(text);
  }
  /** The picked truck, until the shipper's next message: that one may ask for other trucks. */
  pickedTruck() {
    const last = [...document.querySelectorAll("#ns-msgs .ns-msg.user")].at(-1);
    return this.truck && last?.textContent.trim() === this.truck.request ? this.truck : null;
  }
  agentIsWorking() {
    return Boolean($('.ns-inputbar[data-turn-active="true"]'));
  }
  /** Every shipment gets its own chat. This also clears what the agent remembers. */
  newChat() {
    $("#ns-newchat")?.click();
  }
  /** Everything is booked: once the agent has finished, clear its chat for the next shipment. */
  finishShipment() {
    const order = this.order;
    const bar = $(".ns-inputbar");
    const tidy = () => {
      if (this.order === order && this.agentIsWorking()) {
        return;
      }
      watcher.disconnect();
      if (this.order !== order) {
        return; // The shipper has already moved on to another shipment.
      }
      this.newChat();
      $("#load").value = "";
      $("#plans").scrollIntoView({ block: "center" });
    };
    const watcher = new MutationObserver(() => setTimeout(tidy));
    if (bar) {
      watcher.observe(bar, { attributes: true, attributeFilter: ["data-turn-active"] });
    }
    tidy();
  }
  planAnother() {
    this.clearPlans();
    this.mode("type");
    $("#load").value = "";
    $("#load").focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }
  say(text) {
    const input = $("#ns-input");
    const status = $("#assistant-status");
    if (!input) {
      status.scrollIntoView({ block: "center" });
      return;
    }
    input.value = text;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    if (App.needsKey()) {
      try {
        sessionStorage.setItem("delivered-waiting", text);
      } catch {
        // Without storage, the shipper types the request again after adding a key.
      }
      status.textContent = "Your request is ready. Add your AI key below and select Save and start, then press Send.";
      $("#ns-key")?.scrollIntoView({ block: "center" });
      $("#ns-key")?.focus();
      return;
    }
    $("#assistant").scrollIntoView({ block: "start" });
    $("#ns-send").click();
  }

  /** Saving a key loads the page again, so put a waiting request back in the chat box. */
  chatReady() {
    let text = "";
    try {
      text = sessionStorage.getItem("delivered-waiting") || "";
      if (!App.needsKey()) {
        sessionStorage.removeItem("delivered-waiting");
      }
    } catch {
      return;
    }
    const input = $("#ns-input");
    if (text && input && !App.needsKey()) {
      input.value = text;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      $("#assistant-status").textContent = "Your request is in the chat box. Press Send to plan it.";
      $("#assistant").scrollIntoView({ block: "start" });
      input.focus();
    }
  }

  // --- Plans ----------------------------------------------------------------------------
  clearPlans() {
    this.plans = null;
    this.order = null;
    $("#plans").hidden = true;
    $("#plans").replaceChildren();
  }
  makePlans({ offers, ...need }) {
    const truck = this.pickedTruck();
    if (truck) {
      offers = offers.filter((offer) => offer.carrier === truck.name)
        .map((offer) => ({ ...offer, options: offer.options.filter((option) => option.pickupDate === truck.date) }));
    }
    const result = Planner.choose(need, offers);
    if (!result.ok) {
      this.clearPlans();
      return result;
    }
    this.plans = { need, result };
    const box = $("#plans");
    const stones = node("div", "", "stones");
    for (const plan of result.plans) {
      stones.append(this.stone(plan));
    }
    const kg = need.weightKg.toLocaleString("en-IN");
    box.replaceChildren(node("h2", result.plans.length > 1 ? "Your plans" : "Your plan"), node("p", `${kg} kg of ${need.goods}, ${need.from} to ${need.to}. Nothing is booked yet.`, "lead"), stones);
    box.hidden = false;
    return { ...result, shownToShipper: true };
  }
  stone(plan) {
    const card = node("article", "", "stone");
    const body = node("div", "", "body");
    body.append(node("p", plan.priceText, "total"), node("p", `Arrives ${plan.arrives}`, "when"));
    body.firstChild.style.margin = "0";
    if (plan.daysLate) {
      body.append(node("p", `${plan.daysLate} ${plan.daysLate === 1 ? "day" : "days"} after your deadline`, "warn"));
    }
    if (plan.overBudgetBy) {
      body.append(node("p", `${plan.overBudgetBy} over your budget`, "warn"));
    }
    if (plan.leavesBehindKg) {
      body.append(node("p", `Leaves ${plan.leavesBehindKg.toLocaleString("en-IN")} kg behind`, "warn"));
    }
    const parts = node("ul");
    for (const part of plan.parts) {
      const row = node("li");
      const line = node("strong");
      line.append(node("span", part.carrier), node("span", part.priceText));
      row.append(line, node("span", `${part.weightKg.toLocaleString("en-IN")} kg, collected ${part.pickup}, delivered ${part.delivery}`));
      parts.append(row);
    }
    const choose = node("button", `Choose plan ${plan.id}`, "go");
    choose.type = "button";
    choose.addEventListener("click", () => this.choosePlan(plan));
    body.append(parts, choose);
    card.append(node("h3", `Plan ${plan.id}: ${plan.name}`), body);
    return card;
  }

  // --- Booking a chosen plan --------------------------------------------------------------
  /** Ask for the contact details once, for every company in the plan. */
  choosePlan(plan) {
    this.chosen = plan;
    const form = $("#details-form").elements;
    const known = this.details || {};
    const route = `${this.plans.need.from} to ${this.plans.need.to}`;
    form.contactName.value = known.contactName || this.account?.name || "";
    form.phone.value = known.phone || "";
    form.pickupAddress.value = this.detailsRoute === route ? known.pickupAddress : "";
    form.dropAddress.value = this.detailsRoute === route ? known.dropAddress : "";
    showErrors($("#details-form"), {});
    const names = [...new Set(plan.parts.map((part) => part.carrier))].join(" and ");
    $("#details-lead").textContent = `Type this once. Only ${names} will receive it, on their own websites. Our AI agents never see it. By continuing, you let our agent ask ${names} to book plan ${plan.id}, and you confirm each booking yourself. This is a demo, so you can use made-up details.`;
    $("#details").showModal();
    form.phone.focus();
  }
  submitDetails() {
    const form = $("#details-form");
    const given = Object.fromEntries(new FormData(form));
    const first = showErrors(form, detailErrors(given));
    if (first) {
      first.focus();
      return;
    }
    this.details = cleanDetails(given);
    this.detailsRoute = `${this.plans.need.from} to ${this.plans.need.to}`;
    this.order = { plan: this.chosen, booked: this.chosen.parts.map(() => null) };
    $("#details").close();
    this.showOrder();
    this.bookPart(0);
  }
  bookPart(i) {
    if (this.agentIsWorking()) {
      $("#order-note").textContent = "The agent is still working. Try again when it has finished.";
      return;
    }
    const { plan } = this.order;
    const part = plan.parts[i];
    Object.assign(this.order, { active: i, starting: true, cards: document.querySelectorAll("#ns-msgs .ns-action-window").length });
    this.followOrder();
    this.approved = new URL(PARTNERS.find((partner) => partner.name === part.carrier)?.url || "about:blank").host;
    const count = plan.parts.length > 1 ? ` This is part ${i + 1} of ${plan.parts.length}.` : "";
    this.say(`I choose plan ${plan.id}. Please book this part now: ${part.weightKg} kg of ${this.plans.need.goods} with ${part.carrier}, collected on ${part.pickupDate}, for ${part.priceText}.${count} My contact details are ready.`);
  }
  /** The approval given in the details form covers one call to that partner. */
  approvedToBook(peer) {
    const host = String(peer).replace(/^https?:\/\//, "").split("/")[0];
    const yes = Boolean(this.approved) && host === this.approved;
    if (yes) {
      this.approved = "";
    }
    return yes;
  }
  /** Hand the details to one company in the chosen plan. They never reach a model. */
  useDetails(carrier) {
    const part = this.order?.plan.parts.find((item, i) => item.carrier === carrier && !this.order.booked[i]);
    if (!this.details || !part) {
      return { ok: false, reason: "The shipper has not chosen a plan with this company yet. Ask them to select the Choose button on a plan, where the page collects their contact details." };
    }
    return { ok: true, note: `The details are ready and go to ${carrier} privately.`, sly_data: { [CONTACT_KEY]: this.details } };
  }
  /** The company's own Open button, in the chat, while it waits to be selected. */
  static opener() {
    return document.querySelector('#ns-msgs .ns-action-window [data-d="open"]');
  }
  /** Where the booking under way has got to: "", "prepare", "open" or "confirm". */
  orderStep() {
    if (!this.order.starting && !this.agentIsWorking()) {
      return "";
    }
    if (this.order.booked[this.order.active]) {
      return "finish";
    }
    if (DeliveredPage.opener()) {
      return "open";
    }
    const cards = [...document.querySelectorAll("#ns-msgs .ns-action-window")];
    if (cards.length === this.order.cards) {
      return "prepare";
    }
    return cards.at(-1).textContent.includes("Cancelled") ? "finish" : "confirm";
  }
  /** Keep the order's buttons in step with the agent, so none is offered that cannot work yet. */
  followOrder() {
    const order = this.order;
    const chat = $("#ns-msgs");
    const bar = $(".ns-inputbar");
    this.follower?.disconnect();
    if (!chat || !bar) {
      order.starting = false;
      return;
    }
    let shown = null;
    const update = () => {
      if (this.order !== order) {
        this.follower?.disconnect();
        return;
      }
      if (this.agentIsWorking()) {
        order.starting = false;
      }
      const step = this.orderStep();
      if (step !== shown) {
        shown = step;
        this.showOrder();
      }
    };
    this.follower = new MutationObserver(update);
    this.follower.observe(chat, { childList: true, subtree: true });
    this.follower.observe(bar, { attributes: true, attributeFilter: ["data-turn-active"] });
    // If the agent never starts, such as with a wrong key, offer the button again.
    setTimeout(() => {
      order.starting = false;
      update();
    }, 10000);
    update();
  }
  showOrder() {
    const { plan, booked, active } = this.order;
    const step = this.orderStep();
    const list = node("ol", "", "parts");
    plan.parts.forEach((part, i) => {
      const row = node("li");
      const words = node("div");
      words.append(node("strong", `${part.carrier}, ${part.priceText}`), node("br"), node("span", `${part.weightKg.toLocaleString("en-IN")} kg, collected ${part.pickup}, delivered ${part.delivery}`));
      row.append(words);
      if (booked[i]) {
        row.append(node("span", `Booked: ${booked[i]}`, "done"));
      } else if (step === "open" && i === active) {
        const button = node("button", `Open ${part.carrier}`, "go");
        button.type = "button";
        button.addEventListener("click", () => DeliveredPage.opener()?.click());
        row.append(button);
      } else if (step && step !== "finish" && i === active) {
        row.append(node("span", step === "confirm" ? "Waiting for you to confirm" : "Getting ready…", "busy"));
      } else {
        const button = node("button", `Book with ${part.carrier}`, "go");
        button.type = "button";
        button.disabled = Boolean(step);
        button.addEventListener("click", () => this.bookPart(i));
        row.append(button);
      }
      list.append(row);
    });
    const left = booked.filter((item) => !item).length;
    const now = plan.parts[active]?.carrier;
    const steps = {
      prepare: `Our agent is setting up your booking with ${now}. This takes a few seconds.`,
      open: `${now} is ready. Open its window, check the details and confirm there.`,
      confirm: `Confirm the booking in ${now}'s window.`,
    };
    const lead = steps[step] ? steps[step] : left === 0 ? "Everything is booked. Consider it delivered." : left < booked.length ? "One part is booked and stands on its own. Book the other to complete the plan." : "Nothing is booked yet. Book each part when you're ready.";
    const note = node("p", lead, "lead");
    note.id = "order-note";
    note.setAttribute("role", "status");
    $("#plans").replaceChildren(node("h2", left === 0 ? `Plan ${plan.id} is booked` : `Booking plan ${plan.id}`), note, list);
    if (left === 0) {
      const again = node("button", "Plan another shipment", "go again");
      again.type = "button";
      again.addEventListener("click", () => this.planAnother());
      $("#plans").append(again);
    }
  }

  // --- Bookings -------------------------------------------------------------------------
  saveBooking(booking) {
    if (!/^[A-Z]{2}-\d{5}$/.test(booking.bookingNumber)) {
      return { ok: false, reason: "That is not a booking number a partner gives. Nothing was saved." };
    }
    const list = this.bookings;
    if (list.some((item) => item.bookingNumber === booking.bookingNumber)) {
      return { ok: true, note: "This booking was already on the shipper's list." };
    }
    this.bookings = [this.member ? { ...booking, unsaved: true } : booking, ...list];
    this.showBookings();
    this.syncBookings(true);
    const i = this.order ? this.order.plan.parts.findIndex((part, k) => !this.order.booked[k] && part.carrier === booking.carrier && part.weightKg === booking.weightKg) : -1;
    if (i >= 0) {
      this.order.booked[i] = booking.bookingNumber;
      this.showOrder();
      if (this.order.booked.every(Boolean)) {
        this.finishShipment();
      }
    }
    return { ok: true, note: "Shown on the shipper's Bookings page." };
  }
  /** The list for whoever is using the page. A member's list is a copy of the one in their account. */
  get bookings() {
    return Store.get(this.own("bookings"), []);
  }
  set bookings(list) {
    Store.set(this.own("bookings"), list);
  }
  /** Send what the account does not have yet, then read the account's list. One at a time. */
  syncBookings(now = false) {
    if (!Database.session || (!now && Date.now() - (this.syncedAt ?? 0) < 15000)) {
      return Promise.resolve();
    }
    this.syncedAt = Date.now();
    this.syncing = (this.syncing ?? Promise.resolve()).then(() => this.sync()).catch((error) => {
      this.trouble = error.message;
    }).then(() => {
      this.showAccount();
      this.showBookings();
    });
    return this.syncing;
  }
  async sync() {
    const user = Database.session?.userId;
    if (!user) {
      return;
    }
    const same = () => Database.session?.userId === user;
    const profile = Store.get(this.own("member"), {});
    if (profile.unsaved) {
      await Database.add("shippers", { name: profile.name, company: profile.company }, { repeat: true });
      Store.set(this.own("member"), { name: profile.name, company: profile.company });
    } else {
      const [found] = await Database.rows("shippers", "select=name,company");
      if (found && same()) {
        Store.set(this.own("member"), found);
      }
    }
    const waiting = this.bookings.filter((item) => item.unsaved);
    if (waiting.length) {
      await Database.add("delivered_bookings", waiting.map((item) => ({
        booking_number: item.bookingNumber, carrier: item.carrier, route: item.route, goods: item.goods, weight_kg: Math.round(item.weightKg),
        price_text: item.priceText, pickup: item.pickup, delivery: item.delivery,
      })), { repeat: true });
    }
    const rows = await Database.rows("delivered_bookings", "select=*&order=created_at.desc&limit=200");
    if (!same()) {
      return;
    }
    const saved = rows.map((row) => ({
      bookingNumber: row.booking_number, carrier: row.carrier, route: row.route, goods: row.goods, weightKg: row.weight_kg,
      priceText: row.price_text, pickup: row.pickup, delivery: row.delivery,
    }));
    const newer = this.bookings.filter((item) => item.unsaved && !saved.some((row) => row.bookingNumber === item.bookingNumber));
    this.bookings = [...newer, ...saved];
    this.trouble = "";
  }
  async clearBookings() {
    if (!window.confirm(Database.session ? "Clear this list from your account? This cannot be undone. Each partner's desk keeps its own." : "Clear this list? Each partner's desk keeps its own.")) {
      return;
    }
    if (Database.session) {
      try {
        await Database.remove("delivered_bookings", "booking_number=not.is.null");
      } catch (error) {
        this.trouble = error.message;
        this.showBookings();
        return;
      }
    }
    this.bookings = [];
    this.showBookings();
  }
  showBookings() {
    const list = this.bookings;
    const { session } = Database;
    $("#bookings-where").textContent = !session ? "Kept in this browser only."
      : this.trouble ? `${this.trouble} This is the list as we last read it.` : `Saved to your account, ${session.email}.`;
    $("#bookings-where").hidden = !Database.ready;
    $("#save-to-account").hidden = !Database.ready || Boolean(session);
    $("#booking-count").textContent = `(${list.length})`;
    $("#booking-count").hidden = list.length === 0;
    $("#no-bookings").hidden = list.length > 0;
    $("#clear-bookings").hidden = list.length === 0;
    $("#bookings").replaceChildren(...list.map((item) => {
      const card = node("article");
      const left = node("div");
      left.append(node("h2", item.route), node("p", `${item.weightKg.toLocaleString("en-IN")} kg of ${item.goods}`));
      const middle = node("div");
      middle.append(node("strong", item.carrier), node("p", item.bookingNumber));
      const right = node("div");
      right.append(node("strong", `Arrives ${DeliveredPage.readable(item.delivery)}`), node("p", `Collected ${DeliveredPage.readable(item.pickup)}`));
      card.append(left, middle, right, node("div", item.priceText, "amount"));
      return card;
    }));
  }

  // --- Live truck space -----------------------------------------------------------------
  async showSpace() {
    const body = $("#space tbody");
    const rows = [];
    const answers = await PartnerSpace.read(PARTNERS);
    this.partnerAsks = Object.fromEntries(answers.filter(({ asks }) => asks.length).map(({ partner, asks }) => [partner.name, asks.map((ask) => ask.question)]));
    this.lastPickups = Object.fromEntries(answers.filter(({ lastPickup }) => lastPickup).map(({ partner, lastPickup }) => [partner.name, lastPickup]));
    for (const answer of answers) {
      const { partner, days } = answer;
      if (!days) {
        const row = node("tr");
        const cell = node("td", `${partner.name}'s website isn't answering.`);
        cell.colSpan = 4;
        row.append(cell);
        rows.push([`9${partner.name}`, row]);
        continue;
      }
      for (const day of days.slice(0, 4)) {
        const row = node("tr");
        const button = node("button", "Plan with this", "outline");
        button.type = "button";
        button.setAttribute("aria-label", `Plan with ${partner.name} on ${day.label}`);
        button.addEventListener("click", () => this.pickTruck(answer, day));
        const action = node("td");
        action.append(button);
        row.append(node("td", partner.name), node("td", day.label), node("td", `${day.freeKg.toLocaleString("en-IN")} kg`, "num"), action);
        rows.push([day.date + partner.name, row]);
      }
    }
    body.replaceChildren(...rows.sort((a, b) => a[0].localeCompare(b[0])).map((item) => item[1]));
  }

  /** "Plan with this": ask what this truck should carry, with an example filled in. */
  pickTruck({ partner, leastKg, routes, asks }, day) {
    this.picking = { name: partner.name, host: new URL(partner.url).host, date: day.date, freeKg: day.freeKg, leastKg, routes, asks };
    const form = $("#truck-form").elements;
    $("#truck-title").textContent = `Plan with ${partner.name}`;
    $("#truck-lead").textContent = `Collected on ${DeliveredPage.longDay(day.date)}. Up to ${day.freeKg.toLocaleString("en-IN")} kg is free.`;
    $("#truck-who").textContent = `Our agent asks only ${partner.name}. Your name, phone number and address are not sent.`;
    form.weightKg.min = leastKg;
    form.weightKg.max = day.freeKg;
    form.weightKg.value = Math.min(Number(form.weightKg.value) || 500, day.freeKg);
    form.by.min = DeliveredPage.addDays(day.date, 1);
    form.by.value = DeliveredPage.addDays(day.date, 4);
    $("#truck-asks").replaceChildren(...asks.map((ask, i) => {
      const group = node("fieldset");
      group.append(node("legend", ask.question));
      for (const value of ["yes", "no"]) {
        const label = node("label");
        const choice = node("input");
        Object.assign(choice, { type: "radio", name: `ask${i}`, value, checked: ask.example === (value === "yes") });
        label.append(choice, ask[value]);
        group.append(label);
      }
      return group;
    }));
    $("#truck-stop").hidden = true;
    $("#truck").showModal();
  }
  submitTruck() {
    const truck = this.picking;
    const given = Object.fromEntries(new FormData($("#truck-form")));
    const kg = Number(given.weightKg);
    if (!(kg >= truck.leastKg && kg <= truck.freeKg)) {
      this.stop("#truck-stop", "That weight doesn't fit this truck", `${truck.name} can take ${truck.leastKg.toLocaleString("en-IN")} to ${truck.freeKg.toLocaleString("en-IN")} kg that day.`);
      return;
    }
    if (given.from === given.to) {
      this.stop("#truck-stop", "Pickup and delivery are in the same city", "Choose two different cities.");
      return;
    }
    if (truck.routes && !truck.routes.includes(`${given.from} and ${given.to}`) && !truck.routes.includes(`${given.to} and ${given.from}`)) {
      this.stop("#truck-stop", `${truck.name} doesn't run between these cities`, "Choose other cities, or another company's truck.");
      return;
    }
    if (!given.by || given.by <= truck.date) {
      this.stop("#truck-stop", "The delivery day is too early", "Choose a day after the truck leaves.");
      return;
    }
    const answers = truck.asks.map((ask, i) => `${ask.question} ${ask[given[`ask${i}`]]}.`).join(" ");
    this.ask(`I need to move ${kg.toLocaleString("en-IN")} kg of ${given.product.toLowerCase()} from ${given.from} to ${given.to} with ${truck.name} only, collected on ${DeliveredPage.longDay(truck.date)} and no other day. It must arrive by ${DeliveredPage.longDay(given.by)}. ${answers}`, "#truck-stop", truck);
  }

  /** For the agents: today, the calendar, the cities and what Delivered carries. */
  readRules() {
    const today = DeliveredPage.today();
    return {
      today,
      calendar: Array.from({ length: 15 }, (_, i) => DeliveredPage.addDays(today, i)).map((iso) => `${DeliveredPage.longDay(iso)} = ${iso}`),
      cities: CITIES, weCarry: CARRY,
      weCannotCarry: Object.fromEntries(REFUSE.map((item) => [item.name, item.why])),
      partners: PARTNERS.map((partner) => partner.name),
      partnersAlwaysAsk: this.partnerAsks ?? {},
      lastPickupDay: this.lastPickups ?? {},
    };
  }
}

export class App {
  static page = null;
  /** site.js replaces this once the chat has loaded. */
  static needsKey = () => true;
}

if (typeof document !== "undefined" && document.querySelector("#type-form")) {
  App.page = new DeliveredPage();
  App.page.start();
}
