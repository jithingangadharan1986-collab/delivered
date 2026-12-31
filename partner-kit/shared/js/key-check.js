// Stops a key that no known AI provider issues from being saved. Without this, the runtime
// sends it to its default provider, which may not be the one the visitor meant.
import { providerForApiKey } from "../runtime/ui.js";

export class KeyCheck {
  static start() {
    document.addEventListener("click", KeyCheck.check, true);
  }
  static check(event) {
    if (!event.target.closest?.("#ns-apply, #ns-save-profile")) {
      return;
    }
    const field = document.querySelector("#ns-key");
    const key = field.value.trim();
    const address = document.querySelector("#ns-router")?.value.trim() || "";
    const ownProvider = address && !/^https:\/\/(?:eu\.)?api\.otari\.ai\//.test(address);
    let note = document.querySelector("#key-note");
    note?.remove();
    if (!key || ownProvider || providerForApiKey(key)) {
      return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
    note = document.createElement("p");
    note.id = "key-note";
    note.setAttribute("role", "alert");
    note.style.cssText = "margin:8px 0;font-weight:700;color:#A3280F";
    note.textContent = "This isn't a key we recognise, so nothing was saved or sent. Claude keys start with sk-ant-. Copy the full key when you create it: the list in the Claude Console shows only a shortened one.";
    field.closest("label").after(note);
    field.focus();
  }
}
