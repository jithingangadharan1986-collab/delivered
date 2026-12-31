// The booking window that opens on this site when another website's agent books a load.
// The shipper checks the load and confirms with one button when the calling website passed
// their details privately. Otherwise they type the details here. The calling website's
// agents get back the booking number and what was booked, never those details.
import { Carrier } from "../js/carrier.js";
import { CONTACT_KEY, DETAILS, cleanDetails, clearErrorsOnInput, detailErrors, showErrors } from "../js/contact.js";

function element(tag, text = "", className = "") {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) {
    node.className = className;
  }
  return node;
}

export class BookWindow {
  static async start(load, context) {
    const carrier = new Carrier();
    await carrier.refreshSpace();
    const check = carrier.checkBooking(load);
    let caller = "another website";
    try {
      caller = new URL(context?.callerOrigin).host;
    } catch {
      // The bridge gave no origin, so the window says "another website".
    }
    if (!check.ok) {
      return new Promise((resolve) => BookWindow.refused({ carrier, check, caller, resolve }));
    }
    return new Promise((resolve) => BookWindow.show({ carrier, load, check, caller, resolve, given: cleanDetails(context?.slyData?.[CONTACT_KEY]) }));
  }

  /** The page around the window's content, in this company's own style. */
  static frame(name) {
    document.title = `Book with ${name}`;
    document.body.classList.add("book-window");
    const sheet = document.createElement("link");
    sheet.rel = "stylesheet";
    sheet.href = new URL("../styles.css", import.meta.url).href;
    document.head.append(sheet);
    const header = element("header", "", "top");
    header.append(element("span", name, "brand"));
    const main = element("main");
    document.body.append(header, main);
    return main;
  }

  /** Say why the load cannot be booked, instead of closing at once. */
  static refused({ carrier, check, caller, resolve }) {
    const main = BookWindow.frame(carrier.profile.name);
    const back = element("button", `Back to ${caller}`, "primary");
    back.type = "button";
    back.addEventListener("click", () => resolve(check));
    const row = element("div", "", "actions");
    row.append(back);
    const box = element("section", "", "result refused");
    box.append(element("p", check.reason, "reason"), ...(check.needs || []).map((question) => element("p", question)), element("p", "Nothing was booked.", "quiet"), row);
    main.append(element("h1", `${carrier.profile.name} can't book this`), box);
    back.focus();
  }

  static show(state) {
    const { carrier, check } = state;
    const name = carrier.profile.name;
    const main = BookWindow.frame(name);
    const summary = element("section", "", "result");
    summary.append(
      element("p", check.priceText, "price"),
      element("p", `${check.weightKg.toLocaleString("en-IN")} kg of ${check.goods}, ${check.route}.`),
      element("p", `Picked up ${check.pickup}, delivered ${check.delivery}.`),
      element("p", "You pay the driver at pickup. Nothing is charged now.", "quiet"),
    );
    const holder = element("div");
    main.append(element("h1", `Book with ${name}`), summary, holder);
    state.main = main;
    if (state.given) {
      BookWindow.confirm(state, holder);
    } else {
      BookWindow.form(state, holder);
    }
  }

  /** The details came with the request: show them, with one button to book. */
  static confirm(state, holder) {
    const box = element("section", "", "details");
    const list = document.createElement("dl");
    for (const [label, value] of [["Contact", `${state.given.contactName}, ${state.given.phone}`], ["Collect from", state.given.pickupAddress], ["Deliver to", state.given.dropAddress]]) {
      list.append(element("dt", label), element("dd", value));
    }
    const change = element("button", "Change these details", "link");
    change.type = "button";
    change.addEventListener("click", () => BookWindow.form(state, holder));
    const book = element("button", "Confirm booking", "primary");
    book.type = "button";
    book.addEventListener("click", () => BookWindow.finish(state, state.given));
    box.append(element("p", `You gave these details on ${state.caller}.`, "quiet"), list, change, BookWindow.buttons(state, book));
    holder.replaceChildren(box);
    book.focus();
  }

  static form(state, holder) {
    const form = element("form", "", "details");
    form.noValidate = true;
    form.append(element("p", `${state.caller}'s agent gets only the booking number and what was booked. This is a demo, so you can use made-up details.`, "quiet"));
    for (const field of DETAILS) {
      const label = element("label", field.label);
      const input = document.createElement("input");
      Object.assign(input, { name: field.name, type: field.type, autocomplete: field.autocomplete, maxLength: field.maxLength, value: state.given?.[field.name] || "" });
      const error = element("span", "", "error");
      error.id = `${field.name}-error`;
      error.hidden = true;
      input.setAttribute("aria-describedby", error.id);
      label.append(input, error);
      form.append(label);
    }
    const book = element("button", `Book for ${state.check.priceText}`, "primary");
    book.type = "submit";
    form.append(BookWindow.buttons(state, book));
    holder.replaceChildren(form);
    form.elements.contactName.focus();
    clearErrorsOnInput(form);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const details = Object.fromEntries(new FormData(form));
      const first = showErrors(form, detailErrors(details));
      if (first) {
        first.focus();
      } else {
        BookWindow.finish(state, details);
      }
    });
  }

  static buttons(state, book) {
    const cancel = element("button", "Don't book", "plain");
    cancel.type = "button";
    cancel.addEventListener("click", () => {
      state.main.replaceChildren(element("h1", "Not booked"), element("p", "Nothing was booked. You can close this window."));
      state.resolve({ ok: false, reason: "The shipper chose not to book. Nothing was booked." });
    });
    const row = element("div", "", "actions");
    row.append(book, cancel);
    return row;
  }

  static async finish(state, details) {
    for (const button of state.main.querySelectorAll("button")) {
      button.disabled = true;
    }
    const done = await state.carrier.book(state.load, details, state.caller);
    state.main.replaceChildren(
      element("h1", done.ok ? "Booked" : "Not booked"),
      element("p", done.ok ? `Your booking number is ${done.bookingNumber}. It also shows on ${state.caller}.${done.keptOnlyInThisBrowser ? " Our booking system isn't answering, so only this browser has a record of it." : ""}` : done.reason),
    );
    // A moment to read the result: the calling website closes this window when it has it.
    setTimeout(() => state.resolve(done), done.ok ? 1200 : 2500);
  }
}
