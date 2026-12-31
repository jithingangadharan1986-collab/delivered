// The shipper's contact details: the fields, and how they are checked. Delivered and every
// partner use the same rules, so details accepted once are accepted everywhere.
export const DETAILS = [
  { name: "contactName", label: "Your name", type: "text", autocomplete: "name", maxLength: 80 },
  { name: "phone", label: "Mobile number", type: "tel", autocomplete: "tel", maxLength: 16 },
  { name: "pickupAddress", label: "Pickup address", type: "text", autocomplete: "street-address", maxLength: 200 },
  { name: "dropAddress", label: "Delivery address", type: "text", autocomplete: "off", maxLength: 200 },
];

/** The private field that carries the details from Delivered to a partner. No AI model sees it. */
export const CONTACT_KEY = "shipment_contact";

export function detailErrors(details) {
  const errors = {};
  if (!String(details.contactName || "").trim()) {
    errors.contactName = "Enter the name of the person the driver should ask for.";
  }
  if (!/^(?:\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}$/.test(String(details.phone || "").trim())) {
    errors.phone = "Enter a 10-digit Indian mobile number.";
  }
  for (const [field, words] of [["pickupAddress", "where the load is collected"], ["dropAddress", "where it is delivered"]]) {
    if (String(details[field] || "").trim().length < 8) {
      errors[field] = `Enter the full address ${words}.`;
    }
  }
  return errors;
}

/** Keep only the known fields, as short text. Returns null unless they are all valid. */
export function cleanDetails(given) {
  if (!given || typeof given !== "object") {
    return null;
  }
  const details = {};
  for (const field of DETAILS) {
    details[field.name] = String(given[field.name] ?? "").trim().slice(0, field.maxLength);
  }
  return Object.keys(detailErrors(details)).length ? null : details;
}

/** Take away a field's error as soon as the visitor corrects it. */
export function clearErrorsOnInput(form) {
  form.addEventListener("input", (event) => {
    const line = form.querySelector(`#${event.target.name}-error`);
    if (line) {
      line.hidden = true;
      event.target.setAttribute("aria-invalid", "false");
    }
  });
}

/** Show each error under its field and return the first field with one, or null. */
export function showErrors(form, errors) {
  let first = null;
  for (const field of DETAILS) {
    const line = form.querySelector(`#${field.name}-error`);
    line.textContent = errors[field.name] || "";
    line.hidden = !errors[field.name];
    form.elements[field.name].setAttribute("aria-invalid", errors[field.name] ? "true" : "false");
    if (errors[field.name] && !first) {
      first = form.elements[field.name];
    }
  }
  return first;
}
