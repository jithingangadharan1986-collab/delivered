// Reads each partner's next pickup days from the partner's own website, through the same
// bridge its agent uses. No AI model is involved, and nothing about the shipper is sent.
import { ActionBridgeClient } from "../runtime/action-transport.js";

export class PartnerSpace {
  static async read(partners) {
    return Promise.all(partners.map(async (partner) => {
      const client = new ActionBridgeClient(`${partner.url}bridge/action-bridge.html`, partner.name);
      try {
        await client.connect();
        const info = await client.request("execute", { name: "get_service_info", args: {}, requestId: crypto.randomUUID(), slyData: {} });
        return { partner, days: Array.isArray(info?.nextPickups) ? info.nextPickups : null };
      } catch {
        return { partner, days: null };
      } finally {
        client.dispose();
      }
    }));
  }
}
