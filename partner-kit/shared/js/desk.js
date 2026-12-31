// The booking desk: what the company's staff see. Signed-in staff see every booking, from
// the company's database. Without an account it shows the bookings made in this browser.
import { Carrier } from "./carrier.js";
import { CarrierBase } from "./carrier-base.js";
import { Database, accountProblem } from "./database.js";

const $ = (selector) => document.querySelector(selector);

class Desk {
  static carrier = new Carrier();
  static table = `${Database.company}_bookings`;
  /** True once the database has said this person is on the company's staff. */
  static staff = false;
  static creating = false;

  static start() {
    $("#staff-form").addEventListener("submit", (event) => {
      event.preventDefault();
      Desk.submit();
    });
    $("#staff-switch").addEventListener("click", () => Desk.mode(!Desk.creating));
    $("#leave").addEventListener("click", async () => {
      await Database.signOut();
      Desk.refresh();
    });
    $("#clear").addEventListener("click", () => Desk.clear());
    $("#ask").addEventListener("click", () => Desk.ask());
    $("#count input").addEventListener("change", (event) => Desk.countSpace(event.target));
    window.addEventListener("storage", () => Desk.refresh());
    window.addEventListener("focus", () => Desk.refresh());
    setInterval(() => document.visibilityState === "visible" && Desk.staff && Desk.refresh(), 60000);
    Desk.refresh();
  }

  static async refresh() {
    const { session } = Database;
    let note = "Bookings made in this browser.";
    let list = Desk.carrier.bookings();
    let canAsk = false;
    let people = null;
    Desk.staff = false;
    if (session) {
      try {
        const [company] = await Database.rows("partners", `select=counts_space&id=eq.${Database.company}`);
        if (company) {
          list = (await Database.rows(Desk.table, "select=*&order=created_at.desc&limit=200")).map(Desk.fromRow);
          Desk.staff = true;
          $("#count input").checked = company.counts_space;
          note = `Every booking, from any browser. Signed in as ${session.email}.`;
          people = await Desk.call("staff_list");
        } else {
          const waiting = (await Database.rows("staff_requests", `select=partner_id&partner_id=eq.${Database.company}`)).length > 0;
          canAsk = !waiting;
          note = waiting
            ? `Your request is with the owner. Until they approve ${session.email}, this shows only bookings made in this browser.`
            : `${session.email} isn't on our staff list, so this shows only bookings made in this browser.`;
        }
      } catch (error) {
        note = `${error.message} Until then, this shows bookings made in this browser.`;
      }
    }
    $("#which").textContent = note;
    $("#staff").hidden = !Database.ready || Boolean(Database.session);
    $("#leave").hidden = !Database.session;
    $("#count").hidden = !Desk.staff;
    $("#ask").hidden = !canAsk;
    Desk.showPeople(people ?? []);
    Desk.show(list);
  }

  static fromRow(row) {
    return {
      reference: row.reference, route: row.route, goods: row.goods, weightKg: row.weight_kg, price: row.price,
      pickupDate: row.pickup_date, delivery: row.delivery, via: row.via,
      contact: { name: row.contact_name, phone: row.phone, pickupAddress: row.pickup_address, dropAddress: row.drop_address },
    };
  }

  static show(list) {
    const holder = $("#bookings");
    $("#empty").hidden = list.length > 0;
    $("#clear").hidden = list.length === 0;
    holder.replaceChildren();
    for (const booking of list) {
      const card = document.createElement("article");
      const add = (parent, tag, text) => {
        const node = document.createElement(tag);
        node.textContent = text;
        parent.append(node);
      };
      const left = document.createElement("div");
      add(left, "h2", booking.reference);
      add(left, "p", booking.route);
      add(left, "p", `${booking.weightKg.toLocaleString("en-IN")} kg of ${booking.goods}`);
      const middle = document.createElement("div");
      add(middle, "p", `Pick up ${CarrierBase.dayLabel(booking.pickupDate)} from ${booking.contact.pickupAddress}`);
      add(middle, "p", `Deliver ${booking.delivery} to ${booking.contact.dropAddress}`);
      add(middle, "p", `${booking.contact.name}, ${booking.contact.phone}`);
      const right = document.createElement("div");
      add(right, "strong", CarrierBase.rupees(booking.price));
      add(right, "p", `Booked through ${booking.via || "this website"}`);
      card.append(left, middle, right);
      holder.append(card);
    }
  }

  static async clear() {
    const everyone = Desk.staff;
    if (!window.confirm(everyone ? "Delete every booking on this desk, for all staff? This cannot be undone." : "Clear every demo booking on this desk?")) {
      return;
    }
    if (everyone) {
      try {
        await Database.remove(Desk.table, "reference=not.is.null");
      } catch (error) {
        $("#which").textContent = error.message;
        return;
      }
    }
    Desk.carrier.save([]);
    Desk.refresh();
  }

  // --- Who may see the bookings -------------------------------------------------------------
  /** Run one of the database's own functions for this company. */
  static async call(name, values = {}) {
    return Database.table(`rpc/${name}`, { method: "POST", body: { company: Database.company, ...values } });
  }
  /** Ask the owner for access. Asking twice changes nothing. */
  static async ask() {
    try {
      await Database.add("staff_requests", { partner_id: Database.company }, { repeat: true });
      await Desk.refresh();
    } catch (error) {
      $("#which").textContent = error.message;
    }
  }
  /** The staff list. The database sends it only to the owner, so everyone else sees nothing here. */
  static showPeople(people) {
    const row = (someone, ...parts) => {
      const line = document.createElement("li");
      const email = document.createElement("span");
      email.textContent = someone.email;
      const side = document.createElement("div");
      side.append(...parts);
      line.append(email, side);
      return line;
    };
    const button = (text, style, someone, name, question) => {
      const node = document.createElement("button");
      node.type = "button";
      node.className = style;
      node.textContent = text;
      node.setAttribute("aria-label", `${text} ${someone.email}`);
      node.addEventListener("click", () => Desk.decide(node, someone, name, question));
      return node;
    };
    const waiting = people.filter(({ standing }) => standing === "waiting");
    $("#access").hidden = people.length === 0;
    $("#none-waiting").hidden = waiting.length > 0;
    $("#waiting").replaceChildren(...waiting.map((someone) => row(someone,
      button("Approve", "primary", someone, "approve_staff"),
      button("Decline", "plain", someone, "remove_staff"))));
    $("#approved").replaceChildren(...people.filter(({ standing }) => standing !== "waiting").map((someone) => row(someone,
      someone.standing === "owner" ? "Owner" : button("Remove", "plain", someone, "remove_staff", `Remove ${someone.email}? They will no longer see these bookings.`))));
  }
  static async decide(node, someone, name, question) {
    if (question && !window.confirm(question)) {
      return;
    }
    let problem = "";
    node.disabled = true;
    try {
      await Desk.call(name, { someone: someone.person });
    } catch (error) {
      problem = error.message;
    }
    await Desk.refresh();
    $("#access-error").textContent = problem;
    $("#access-error").hidden = !problem;
  }

  static async countSpace(box) {
    box.disabled = true;
    try {
      await Database.change("partners", `id=eq.${Database.company}`, { counts_space: box.checked });
    } catch (error) {
      box.checked = !box.checked;
      $("#which").textContent = error.message;
    }
    box.disabled = false;
  }

  // --- The staff form -----------------------------------------------------------------------
  static mode(creating) {
    Desk.creating = creating;
    $("#staff-title").textContent = creating ? "Create a staff account" : "Staff sign-in";
    $("#staff-lead").textContent = creating ? "The owner then approves you. This demo can't email you a new password, so keep yours safe." : "Staff see every booking, from any browser.";
    $("#staff-form button[type=submit]").textContent = creating ? "Create account" : "Sign in";
    $("#staff-switch").textContent = creating ? "I have an account" : "Create a staff account";
    $("#staff-form").elements.password.autocomplete = creating ? "new-password" : "current-password";
    $("#staff-error").hidden = true;
  }
  static async submit() {
    const form = $("#staff-form");
    const button = form.querySelector("button[type=submit]");
    const email = form.elements.email.value.trim();
    const password = form.elements.password.value;
    let problem = accountProblem(email, password, Desk.creating);
    if (!problem) {
      button.disabled = true;
      try {
        if (Desk.creating) {
          await Database.createAccount(email.split("@")[0], email, password);
          await Desk.ask();
        } else {
          await Database.signIn(email, password);
        }
        form.reset();
        Desk.mode(false);
        await Desk.refresh();
      } catch (error) {
        problem = error.message;
      }
      button.disabled = false;
    }
    $("#staff-error").textContent = problem;
    $("#staff-error").hidden = !problem;
  }
}

Desk.start();
