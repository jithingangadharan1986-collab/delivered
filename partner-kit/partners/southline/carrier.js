// Southline Surface: shared trucks. Cheaper and slower, and open to a sensible offer.
import { CarrierBase } from "./carrier-base.js";

export class Carrier extends CarrierBase {
  get profile() {
    return {
      name: "Southline Surface",
      prefix: "SL",
      summary: "Part loads on shared trucks across eight cities, Monday to Saturday.",
      minKg: 50,
      maxKg: 5000,
      runsOn: [1, 2, 3, 4, 5, 6],
      freeByWeekday: [0, 2500, 1800, 1200, 2500, 900, 1600],
      pricing: "By weight and distance, or by volume when the load is bulky. Loads that cannot be stacked cost more. Bringing the load to our depot costs less.",
      asks: [
        { field: "stackable", question: "Can other goods be stacked on top of these boxes?", exampleAnswer: true },
        { field: "dropAtDepot", question: "Will you bring the load to our depot, or should we collect it from your door?", answers: { yes: "We'll bring it to the depot", no: "Collect from our door" }, exampleAnswer: false },
      ],
      refuses: {
        perishable: "Our trucks are not chilled and take two days or more.",
        chemical: "It counts as hazardous, and our shared trucks also carry food.",
        explosive: "It needs a vehicle licensed for explosives.",
        fuel: "It needs a licensed tanker.",
        gas_cylinder: "It needs an approved carrier.",
        alcohol: "We do not hold the state permits.",
        valuables: "It needs a secure, insured vehicle.",
        live_animals: "Our trucks are not built for animals.",
        weapons: "We do not hold the licence.",
      },
    };
  }

  transit(load, km) {
    return { days: 1 + Math.ceil(km / 350), by: "by 6 pm" };
  }

  price(load, km) {
    let kg = Math.max(load.weightKg, (Number(load.volumeM3) || 0) * 200);
    const breakdown = [];
    if (kg > load.weightKg) {
      breakdown.push(`Bulky load, charged as ${Math.round(kg)} kg`);
    }
    if (!load.stackable) {
      kg *= 1.25;
      breakdown.push("Cannot be stacked: 25% more space");
    }
    const handling = load.dropAtDepot ? 200 : 600;
    breakdown.push(load.dropAtDepot ? "You bring it to our depot" : "Collected from your door");
    const least = 900;
    const list = Math.max(least, CarrierBase.up50(kg * km * 0.032 + handling));
    // How far this partner bends. A live company keeps this on its server, because
    // anyone can read a website's code.
    return { list, floor: CarrierBase.up50(list * 0.945), breakdown, start: handling, perKg: (kg / load.weightKg) * km * 0.032, least };
  }
}
