// Which partners the shipper lets our agent ask for prices. Everyone is ticked at the
// start. Selecting "Plan my shipment", under a line that says who will be asked, is the
// shipper's one choice for all of them, so no partner needs a card of its own.
const $ = (selector) => document.querySelector(selector);
const KEY = "delivered-may-ask";

export class PartnerChoice {
  /** :param partners: Every partner, each with name and url. */
  constructor(partners) {
    this.partners = partners.map(({ name, url }) => ({ name, host: new URL(url).host }));
    // The choice lasts for this tab's visit: saving an AI key loads the page again.
    this.allowed = null;
    try {
      const kept = JSON.parse(sessionStorage.getItem(KEY));
      this.allowed = Array.isArray(kept) ? new Set(kept) : null;
    } catch {
      // Without storage, the shipper is asked again after the page loads.
    }
    this.refused = null;
  }

  /** Put one tick box for each partner on the page. */
  show() {
    const list = $("#ask-list");
    for (const { name, host } of this.partners) {
      const label = document.createElement("label");
      const box = document.createElement("input");
      box.type = "checkbox";
      box.value = host;
      box.checked = !this.allowed || this.allowed.has(host);
      const site = document.createElement("small");
      site.textContent = host;
      label.append(box, name, site);
      list.append(label);
    }
    list.addEventListener("change", () => this.describe());
    this.describe();
  }

  get ticked() {
    return [...document.querySelectorAll("#ask-list input:checked")].map((box) => box.value);
  }

  /** "Southline Surface and Quickaxle Express", "all 50 partners" or "12 of 50 partners". */
  nameThem(hosts) {
    const chosen = this.partners.filter((partner) => hosts.includes(partner.host));
    if (chosen.length <= 3) {
      return new Intl.ListFormat("en", { type: "conjunction" }).format(chosen.map((partner) => partner.name));
    }
    return chosen.length === this.partners.length ? `all ${chosen.length} partners` : `${chosen.length} of ${this.partners.length} partners`;
  }

  describe() {
    const hosts = this.ticked;
    $("#ask-who").textContent = hosts.length
      ? `When you select Plan my shipment, our agent asks ${this.nameThem(hosts)} for prices. Your name, phone number and address are not sent.`
      : "Tick at least one partner, so our agent can get you a price.";
  }

  /**
   * The shipper selected "Plan my shipment": the ticked partners may be asked.
   *
   * :param picked: The host of a partner whose own truck the shipper picked, if they did.
   * :return: False when no partner is ticked, so nothing was allowed.
   */
  allowTicked(picked) {
    const hosts = [...new Set([...this.ticked, ...(picked ? [picked] : [])])];
    if (hosts.length === 0) {
      return false;
    }
    this.keep(hosts);
    return true;
  }

  keep(hosts) {
    this.allowed = new Set(hosts);
    this.refused = null;
    try {
      sessionStorage.setItem(KEY, JSON.stringify(hosts));
    } catch {
      // The choice still lasts until the page closes.
    }
  }

  /**
   * Decide one call to a partner. A shipper who typed straight into the chat has not
   * chosen yet, so they get one card that covers every ticked partner.
   *
   * :param info: The runtime's details of the call, with peerOrigin as a host.
   * :param ask: Shows the runtime's card for the given details and gives its answer.
   * :param turn: Something unique to this message. A refusal covers the rest of it.
   * :return: "allow" or "decline".
   */
  async decide(info, ask, turn) {
    const known = this.partners.some((partner) => partner.host === info.peerOrigin);
    if (!known) {
      return (await ask(info)) === "decline" ? "decline" : "allow";
    }
    if (!this.allowed) {
      if (this.refused === turn) {
        return "decline";
      }
      const hosts = this.ticked;
      if (hosts.length === 0) {
        return "decline";
      }
      const answer = await ask({ ...info, peerLabel: this.nameThem(hosts), peerOrigin: hosts.join(", "), est: null });
      if (answer !== "allow" && answer !== "always") {
        this.refused = turn;
        return "decline";
      }
      this.keep(hosts);
    }
    return this.allowed.has(info.peerOrigin) ? "allow" : "decline";
  }
}
