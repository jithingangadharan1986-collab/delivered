// Reads each partner's next pickup days, its limits, and the questions it asks every shipper, from the partner's own website, through the same bridge its agent uses. No AI model is involved, and nothing about the shipper is sent.
import { ActionBridgeClient } from "../runtime/action-transport.js";

const words = (value, most) => String(value ?? "").slice(0, most);

export class PartnerSpace {
  /** A partner's yes or no questions, with the words for each answer. */
  static asks(info) {
    return (Array.isArray(info?.asksEveryShipper) ? info.asksEveryShipper : []).filter((ask) => ask?.question).slice(0, 5).map((ask) => ({
      question: words(ask.question, 200),
      yes: words(ask.answers?.yes || "Yes", 60),
      no: words(ask.answers?.no || "No", 60),
      example: ask.exampleAnswer === true,
    }));
  }

  static async read(partners) {
    return Promise.all(partners.map(async (partner) => {
      const client = new ActionBridgeClient(`${partner.url}bridge/action-bridge.html`, partner.name);
      try {
        await client.connect();
        const info = await client.request("execute", { name: "get_service_info", args: {}, requestId: crypto.randomUUID(), slyData: {} });
        return {
          partner,
          days: Array.isArray(info?.nextPickups) ? info.nextPickups : null,
          lastPickup: /^\d{4}-\d{2}-\d{2}$/.test(info?.lastPickup) ? info.lastPickup : null,
          leastKg: Number(info?.weightKg?.least) || 1,
          routes: Array.isArray(info?.routes?.weGoBetween) ? info.routes.weGoBetween.map(String) : null,
          asks: PartnerSpace.asks(info),
        };
      } catch {
        return { partner, days: null, lastPickup: null, asks: [] };
      } finally {
        client.dispose();
      }
    }));
  }
}
