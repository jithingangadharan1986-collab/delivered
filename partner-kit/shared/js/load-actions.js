// The actions' descriptions, shared by the page (site-actions.js) and the bridge that
// other websites' agents use (bridge/bridge-actions.js), so both follow one contract.
import { Carrier } from "./carrier.js";
import { CarrierBase } from "./carrier-base.js";
import { CONTACT_KEY } from "./contact.js";

const carrier = new Carrier();
const REQUIRED = ["from", "to", "goods", "goodsClass", "weightKg", "pickupDate"];
const AGREED = { type: "integer", minimum: 1, maximum: 10000000, description: "The price in rupees from quote_load that the shipper agreed to." };

export class LoadActions {
  static info(execute) {
    return {
      name: "get_service_info",
      description: "Read today's date, the cities served, weight limits, the next pickup days with free space, what this company cannot carry, the questions it asks every shipper, how it prices, and payment. Work out dates from today's date here.",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute,
    };
  }

  static quote(execute) {
    return {
      name: "quote_load",
      description: "Check a load against this company's rules and free space, and price it. Changes nothing. With ok false, read reason, and put each question in needs to the shipper. Give targetPrice when the shipper or another agent asks for a lower price: the answer is this company's own.",
      effect: "read",
      inputSchema: {
        type: "object", additionalProperties: false, required: REQUIRED,
        properties: {
          ...carrier.loadSchema(),
          targetPrice: { type: "integer", minimum: 1, maximum: 10000000, description: "The price in rupees being asked for." },
        },
      },
      execute,
    };
  }

  static options(execute) {
    const { pickupDate, ...load } = carrier.loadSchema();
    return {
      name: "find_options",
      description: "List every way this company could move a load by a deadline: each pickup day, how much of the load fits that day, when it arrives and what that part costs. Use it when a load may not fit on one truck, when dates are flexible, or when another agent is planning a shipment. Changes nothing.",
      effect: "read",
      inputSchema: {
        type: "object", additionalProperties: false, required: ["from", "to", "goods", "goodsClass", "weightKg", "latestDelivery"],
        properties: {
          ...load,
          earliestPickup: { type: "string", format: "date", description: "The first day the load is ready, YYYY-MM-DD. Leave out for tomorrow." },
          latestDelivery: { type: "string", format: "date", description: "The last acceptable delivery day, YYYY-MM-DD." },
        },
      },
      execute,
    };
  }

  static bookingSchema() {
    const asked = carrier.profile.asks.map((ask) => ask.field);
    return {
      type: "object", additionalProperties: false, required: [...REQUIRED, ...asked, "agreedPrice"],
      properties: { ...carrier.loadSchema(), agreedPrice: AGREED },
    };
  }

  static placeBooking(execute) {
    const schema = LoadActions.bookingSchema();
    for (const field of CarrierBase.DETAILS) {
      schema.properties[field.name] = { type: "string", minLength: 1, maxLength: field.maxLength, description: `${field.label}, as the visitor gave it.` };
      schema.required.push(field.name);
    }
    return {
      name: "place_booking",
      description: "Book a load for a visitor on this website, at a price from quote_load that they agreed to. Ask for any missing name, mobile number or address first. The browser asks the visitor to confirm. Returns the booking number.",
      effect: "irreversible",
      inputSchema: schema,
      execute,
    };
  }

  static bookLoad(execute, callers) {
    return {
      name: "book_load",
      description: "Book a load for another website's visitor, at a price from quote_load that they agreed to. A window opens on this company's own site, where the visitor checks and confirms the booking. Their name, mobile number and addresses reach that window privately, or they type them there, so never ask for them or say they are missing. Returns the booking number, or ok false with the reason, such as the visitor cancelling.",
      effect: "irreversible",
      availability: "bridge",
      callerOrigins: callers,
      confirmsInWindow: true,
      slyData: { reads: [CONTACT_KEY] },
      inputSchema: LoadActions.bookingSchema(),
      execute,
    };
  }

  /** Separate the load from the visitor's own details. */
  static split(args) {
    const load = { ...args };
    const details = {};
    for (const field of CarrierBase.DETAILS) {
      details[field.name] = load[field.name];
      delete load[field.name];
    }
    return { load, details };
  }
}
