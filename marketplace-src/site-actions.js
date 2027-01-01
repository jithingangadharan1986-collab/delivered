// The Delivered page's own actions for its agents.
import { App } from "./js/app.js";
import { CONTACT_KEY } from "./js/contact.js";

const DATE = { type: "string", format: "date" };
const RUPEES = { type: "number", minimum: 0, maximum: 10000000 };
const KG = { type: "number", minimum: 0, maximum: 100000 };

/** Calls the runtime's registry with a register(definition) method. */
export function registerActions(actions) {
  actions.register({
    name: "get_shipping_rules",
    description: "Read today's date, a calendar that gives the date for each coming weekday, the cities served, what Delivered carries and cannot carry, the questions each partner asks every shipper, and the last pickup day each partner takes bookings for.",
    effect: "read",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    execute: () => App.page.readRules(),
  });
  actions.register({
    name: "make_plans",
    description: "Work out the best plans from the partners' offers, including split loads and later dates, and show them to the shipper as cards. Copy every number from the partners' replies. Include options after the deadline, so that a cheaper later plan can be compared. Books nothing.",
    effect: "write",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["from", "to", "goods", "weightKg", "offers"],
      properties: {
        from: { type: "string", maxLength: 40 }, to: { type: "string", maxLength: 40 },
        goods: { type: "string", maxLength: 80, description: "The goods in the shipper's words." },
        weightKg: { ...KG, minimum: 1, description: "The whole load." },
        latestDelivery: { ...DATE, description: "The shipper's deadline, YYYY-MM-DD. Leave out if they gave none." },
        budget: { ...RUPEES, minimum: 1, description: "The shipper's limit in rupees. Leave out if they gave none." },
        offers: {
          type: "array", minItems: 1, maxItems: 6,
          items: {
            type: "object", additionalProperties: false, required: ["carrier", "startingCharge", "pricePerKg", "options"],
            properties: {
              carrier: { type: "string", maxLength: 60 },
              startingCharge: RUPEES, pricePerKg: RUPEES, leastPrice: RUPEES, smallestPartKg: KG,
              options: {
                type: "array", minItems: 1, maxItems: 12,
                items: {
                  type: "object", additionalProperties: false, required: ["pickupDate", "deliverDate", "canTakeKg"],
                  properties: { pickupDate: DATE, deliverDate: DATE, canTakeKg: KG },
                },
              },
            },
          },
        },
      },
    },
    execute: (args) => App.page.makePlans(args),
  });
  actions.register({
    name: "use_contact_details",
    description: "Get the shipper's contact details ready for one company's booking. They go to that company privately, and you never see them. Call it once, just before you ask that company to book.",
    effect: "write",
    slyData: { writes: [CONTACT_KEY] },
    inputSchema: {
      type: "object", additionalProperties: false, required: ["carrier"],
      properties: { carrier: { type: "string", maxLength: 60, description: "The company that will book this part." } },
    },
    execute: ({ carrier }) => App.page.useDetails(carrier),
  });
  actions.register({
    name: "save_booking",
    description: "Add a finished booking to the shipper's Bookings page. Call it once for each booking number a partner returned, with the partner's own values.",
    effect: "write",
    inputSchema: {
      type: "object", additionalProperties: false,
      required: ["carrier", "bookingNumber", "route", "goods", "weightKg", "priceText", "pickup", "delivery"],
      properties: {
        carrier: { type: "string", maxLength: 60 }, bookingNumber: { type: "string", minLength: 4, maxLength: 20 },
        route: { type: "string", maxLength: 80 }, goods: { type: "string", maxLength: 80 }, weightKg: KG,
        priceText: { type: "string", maxLength: 20 }, pickup: { type: "string", maxLength: 40 }, delivery: { type: "string", maxLength: 100 },
      },
    },
    execute: (args) => App.page.saveBooking(args),
  });
}
