// The booking desk: what the company's staff see. It reads the bookings kept in this
// browser, and updates when one is made in another tab or window.
import { Carrier } from "./carrier.js";
import { CarrierBase } from "./carrier-base.js";

class Desk {
  static carrier = new Carrier();

  static show() {
    const list = Desk.carrier.bookings();
    const holder = document.querySelector("#bookings");
    document.querySelector("#empty").hidden = list.length > 0;
    document.querySelector("#clear").hidden = list.length === 0;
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
}

Desk.show();
document.querySelector("#clear").addEventListener("click", () => {
  if (window.confirm("Clear every demo booking on this desk?")) {
    Desk.carrier.save([]);
    Desk.show();
  }
});
window.addEventListener("storage", Desk.show);
window.addEventListener("focus", Desk.show);
