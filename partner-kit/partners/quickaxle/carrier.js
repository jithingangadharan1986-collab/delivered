// Quickaxle Express: direct vans. Next day on shorter routes, at a fixed price.
import { CarrierBase } from "./carrier-base.js";
import { CITIES, kmBetween } from "./cities.js";

export class Carrier extends CarrierBase {
  static MAX_KM = 600;
  static COLLECTION = "Our van collects from your door and delivers to the door. Both are included in the price.";

  get profile() {
    return {
      name: "Quickaxle Express",
      prefix: "QX",
      summary: "Direct vans with next-day delivery on routes up to 600 km, every day of the week.",
      minKg: 5,
      maxKg: 800,
      runsOn: [0, 1, 2, 3, 4, 5, 6],
      freeByWeekday: [400, 800, 800, 800, 800, 800, 800],
      pricing: "Fixed. One van for the route, by weight and distance. Door collection and delivery are included. Fragile loads cost 10% more for extra padding and a second handler.",
      asks: [
        { field: "fragile", question: "Can anything in the load break?", exampleAnswer: false },
        { field: "receiverUntil9pm", question: "Will someone be there to receive it until 9 pm?", exampleAnswer: true },
      ],
      refuses: {
        battery: "Our vans run overnight with no driver change, so we do not take batteries.",
        chemical: "It counts as hazardous, and our vans are not equipped for it.",
        explosive: "It needs a vehicle licensed for explosives.",
        fuel: "It needs a licensed tanker.",
        gas_cylinder: "It needs an approved carrier.",
        alcohol: "We do not hold the state permits.",
        valuables: "It needs a secure, insured vehicle.",
        live_animals: "Our vans are not built for animals.",
        weapons: "We do not hold the licence.",
      },
    };
  }

  routeProblem(load, km) {
    return km > Carrier.MAX_KM
      ? `${load.from} to ${load.to} is about ${km.toLocaleString("en-IN")} km. We only take routes we can finish by the next day, up to ${Carrier.MAX_KM} km.`
      : "";
  }

  /** Serving two cities does not mean serving the road between them, so list the pairs. */
  info() {
    const pairs = CITIES.flatMap((from, i) => CITIES.slice(i + 1).map((to) => ({ name: `${from} and ${to}`, km: kmBetween(from, to) })));
    return {
      ...super.info(),
      routes: {
        rule: `Only between cities up to ${Carrier.MAX_KM} km apart, in either direction.`,
        weGoBetween: pairs.filter((pair) => pair.km <= Carrier.MAX_KM).map((pair) => pair.name),
        weDoNotGoBetween: pairs.filter((pair) => pair.km > Carrier.MAX_KM).map((pair) => `${pair.name}, about ${pair.km.toLocaleString("en-IN")} km`),
      },
    };
  }

  /** Tell planners how the load is collected, so they need not ask. */
  options(load) {
    const answer = super.options(load);
    return answer.ok ? { ...answer, collection: Carrier.COLLECTION } : answer;
  }

  transit(load) {
    return load.receiverUntil9pm ? { days: 1, by: "by 9 pm" } : { days: 2, by: "by 10 am, because nobody can receive it the evening before" };
  }

  price(load, km) {
    const kg = Math.max(load.weightKg, (Number(load.volumeM3) || 0) * 200);
    const breakdown = ["Direct van, no other stops", "Collected from your door, included"];
    if (kg > load.weightKg) {
      breakdown.push(`Bulky load, charged as ${Math.round(kg)} kg`);
    }
    let amount = kg * km * 0.044 + 1200;
    if (load.fragile) {
      amount *= 1.1;
      breakdown.push("Fragile: padding and a second handler");
    }
    const list = CarrierBase.up50(amount);
    const extra = load.fragile ? 1.1 : 1;
    return { list, floor: list, breakdown, start: 1200 * extra, perKg: (kg / load.weightKg) * km * 0.044 * extra, least: 0 };
  }
}
