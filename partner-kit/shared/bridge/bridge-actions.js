// What this site shares with other websites' agents. Reads run in a hidden frame on this
// site's origin. A booking opens a window on this site, where the shipper confirms it.
import { Carrier } from "../js/carrier.js";
import { LoadActions } from "../js/load-actions.js";
import { BOOKING_CALLERS } from "./callers.js";
import { BookWindow } from "./book-window.js";

export function registerActions(actions) {
  const carrier = new Carrier();
  // Any agent on the open web may ask for a price: the quote form shows the same facts.
  const open = { availability: "bridge", callerOrigins: ["*"] };
  actions.register({ ...LoadActions.info(async () => { await carrier.refreshSpace(); return carrier.info(); }), ...open });
  actions.register({ ...LoadActions.quote(async (load) => { await carrier.refreshSpace(); return carrier.quote(load); }), ...open });
  actions.register({ ...LoadActions.options(async (load) => { await carrier.refreshSpace(); return carrier.options(load); }), ...open });
  // Only named websites may start a booking.
  actions.register(LoadActions.bookLoad(BookWindow.start, BOOKING_CALLERS));
}
