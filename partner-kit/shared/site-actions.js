// This site's own actions for its assistant. Each wraps a method the page's buttons use.
import { App } from "./js/page.js";
import { LoadActions } from "./js/load-actions.js";

/** Calls the runtime's registry with a register(definition) method. */
export function registerActions(actions) {
  actions.register(LoadActions.info(async () => { await App.page.carrier.refreshSpace(); return App.page.readState(); }));
  actions.register(LoadActions.quote(async (load) => { await App.page.carrier.refreshSpace(); return App.page.quote(load); }));
  actions.register(LoadActions.options(async (load) => { await App.page.carrier.refreshSpace(); return App.page.carrier.options(load); }));
  actions.register(LoadActions.placeBooking((args) => {
    const { load, details } = LoadActions.split(args);
    return App.page.book(load, details);
  }));
}
