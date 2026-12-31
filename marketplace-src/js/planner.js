// Turns the partners' offers into shipment plans. All the arithmetic is here, in code:
// the agent decides what to ask, what to relax and how to explain the trade-off.
const DAY_MS = 86400000;

export class Planner {
  static ROUND = 50;

  static isDate(value) {
    return /^\d{4}-\d{2}-\d{2}$/.test(String(value || "")) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
  }
  static dayLabel(iso) {
    return new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" }).format(new Date(`${iso}T00:00:00Z`));
  }
  static rupees(amount) {
    return `₹${Math.round(amount).toLocaleString("en-IN")}`;
  }
  static cost(offer, kg) {
    return Math.max(offer.leastPrice || 0, Math.ceil(Number((offer.startingCharge + offer.pricePerKg * kg).toFixed(2)) / Planner.ROUND) * Planner.ROUND);
  }

  static leg(slot, kg) {
    return { carrier: slot.offer.carrier, weightKg: kg, pickupDate: slot.pickupDate, deliverDate: slot.deliverDate, price: Planner.cost(slot.offer, kg) };
  }

  static plan(legs, need) {
    const price = legs.reduce((sum, leg) => sum + leg.price, 0);
    const arrives = legs.map((leg) => leg.deliverDate).sort().at(-1);
    const kg = legs.reduce((sum, leg) => sum + leg.weightKg, 0);
    return {
      legs, price, arrives, weightKg: kg, shortByKg: need.weightKg - kg,
      onTime: !need.latestDelivery || arrives <= need.latestDelivery,
      withinBudget: !need.budget || price <= need.budget,
      daysLate: need.latestDelivery ? Math.max(0, (Date.parse(arrives) - Date.parse(need.latestDelivery)) / DAY_MS) : 0,
    };
  }

  /** Every way to carry the whole load on one or two trucks. */
  static combine(need, offers) {
    const slots = [];
    for (const offer of offers) {
      for (const option of offer.options) {
        if (option.canTakeKg > 0 && Planner.isDate(option.pickupDate) && Planner.isDate(option.deliverDate)) {
          slots.push({ offer, ...option });
        }
      }
    }
    const plans = [];
    slots.forEach((one, i) => {
      if (one.canTakeKg >= need.weightKg) {
        plans.push(Planner.plan([Planner.leg(one, need.weightKg)], need));
      }
      for (const two of slots.slice(i + 1)) {
        if (one.canTakeKg + two.canTakeKg < need.weightKg) {
          continue;
        }
        // Fill the truck that costs less per kg first. The other takes the rest.
        const [first, second] = one.offer.pricePerKg <= two.offer.pricePerKg ? [one, two] : [two, one];
        const least = second.offer.smallestPartKg || 1;
        const firstKg = Math.min(first.canTakeKg, need.weightKg - least);
        const restKg = need.weightKg - firstKg;
        if (restKg <= second.canTakeKg && restKg >= least && firstKg >= (first.offer.smallestPartKg || 1)) {
          plans.push(Planner.plan([Planner.leg(first, firstKg), Planner.leg(second, restKg)], need));
        }
      }
    });
    return { plans, slots };
  }

  static cheapest(plans) {
    return [...plans].sort((a, b) => a.price - b.price || a.legs.length - b.legs.length || a.arrives.localeCompare(b.arrives))[0] || null;
  }

  /**
   * Pick the few plans worth showing, and say how they differ.
   *
   * need: {weightKg, latestDelivery?, budget?}. offers: [{carrier, startingCharge,
   * pricePerKg, leastPrice, smallestPartKg, options: [{pickupDate, deliverDate, canTakeKg}]}].
   */
  static choose(need, offers) {
    const { plans, slots } = Planner.combine(need, offers);
    const picked = [];
    const add = (name, plan) => {
      if (plan && !picked.some((item) => item.plan === plan)) {
        picked.push({ name, plan });
      }
    };
    if (plans.length) {
      const onTime = plans.filter((plan) => plan.onTime);
      const best = Planner.cheapest(onTime.filter((plan) => plan.withinBudget)) || Planner.cheapest(onTime);
      add(need.latestDelivery ? "On time" : "Best price", best);
      const cheapest = Planner.cheapest(plans);
      if (!best || cheapest.price < best.price) {
        add(cheapest.onTime ? "Lowest price" : "Cheaper, later", cheapest);
      }
      add("One truck", Planner.cheapest(onTime.filter((plan) => plan.legs.length === 1)));
      const fastest = [...plans].sort((a, b) => a.arrives.localeCompare(b.arrives) || a.price - b.price)[0];
      if (!best || fastest.arrives < best.arrives) {
        add("Fastest", fastest);
      }
    } else if (slots.length) {
      // Nothing carries it all. Show the most that can go, on up to two trucks.
      const biggest = [...slots].sort((a, b) => b.canTakeKg - a.canTakeKg).slice(0, 2);
      add("Part of the load", Planner.plan(biggest.map((slot) => Planner.leg(slot, slot.canTakeKg)), need));
    }
    const shown = picked.slice(0, 3).map(({ name, plan }, i) => Planner.describe("ABC"[i], name, plan, need));
    return {
      ok: shown.length > 0,
      ...(shown.length ? {} : { reason: "The partners' offers leave no way to move this load. Ask the shipper which limit can change: the date, the weight or the product." }),
      wholeLoadPossible: plans.length > 0,
      onTimePossible: plans.some((plan) => plan.onTime),
      withinBudgetPossible: plans.some((plan) => plan.withinBudget),
      plans: shown,
    };
  }

  static describe(id, name, plan, need) {
    return {
      id, name,
      trucks: plan.legs.length,
      price: plan.price, priceText: Planner.rupees(plan.price),
      arrives: Planner.dayLabel(plan.arrives), arrivesDate: plan.arrives,
      meetsDeadline: plan.onTime, daysLate: plan.daysLate,
      withinBudget: plan.withinBudget,
      ...(need.budget && !plan.withinBudget ? { overBudgetBy: Planner.rupees(plan.price - need.budget) } : {}),
      ...(plan.shortByKg > 0 ? { leavesBehindKg: plan.shortByKg } : {}),
      parts: plan.legs.map((leg) => ({
        carrier: leg.carrier, weightKg: leg.weightKg, price: leg.price, priceText: Planner.rupees(leg.price),
        pickupDate: leg.pickupDate, pickup: Planner.dayLabel(leg.pickupDate), delivery: Planner.dayLabel(leg.deliverDate),
      })),
    };
  }
}
