import { isBackEvent } from "../../../platform/sharedKeys.js";
import { isLocked, unlock } from "../../../livetv/data/liveTvLock.js";

let active;

export function requestUnlock(sourceId, channel) {
  if (!isLocked(sourceId, channel)) return Promise.resolve(true);
  return promptLiveTvPin("Enter PIN", (pin) => unlock(sourceId, channel, pin));
}

// Resolve false when dismissed. Never store or render the digits themselves.
export function promptLiveTvPin(
  title,
  verifyPin,
  failure = "Incorrect PIN. Try again in a moment."
) {
  const app = document.getElementById("app");
  if (!app || active) return Promise.resolve(false);
  return new Promise((resolve) => {
    const previous = document.activeElement;
    const layer = document.createElement("div");
    layer.className = "livetv-popup-layer livetv-pin-layer";
    layer.innerHTML = `<div class="livetv-popup mui-card" role="dialog" aria-modal="true"><h2></h2><p class="livetv-pin-progress" aria-live="polite"></p><div class="livetv-pin-pad">${["1", "2", "3", "4", "5", "6", "7", "8", "9", "Clear", "0", "Cancel"].map((key) => `<button class="mui-focusable" tabindex="-1">${key}</button>`).join("")}</div></div>`;
    layer.querySelector("h2").textContent = title;
    app.appendChild(layer);
    active = layer;
    let index = 0;
    let value = "";
    let busy = false;
    const buttons = Array.prototype.slice.call(layer.querySelectorAll("button"));
    const progress = layer.querySelector(".livetv-pin-progress");
    const update = (message) => {
      progress.textContent = message || `${value.length} of 4 digits`;
    };
    const focus = () => {
      buttons.forEach((button, i) => button.classList.toggle("focused", i === index));
      buttons[index].focus();
    };
    const close = (result) => {
      if (active !== layer) return;
      active = null;
      window.removeEventListener("keydown", press, true);
      window.removeEventListener("keyup", release, true);
      layer.remove();
      if (previous?.isConnected) previous.focus();
      value = "";
      resolve(result);
    };
    const enter = async (digit) => {
      if (digit === "Cancel") {
        close(false);
        return;
      }
      if (busy) return;
      if (digit === "Clear") {
        value = "";
        update();
        return;
      }
      value += digit;
      update();
      if (value.length < 4) return;
      busy = true;
      let valid = false;
      try {
        valid = await verifyPin(value);
      } catch (_) {
        /* Remain locked. */
      }
      if (active !== layer) return;
      value = "";
      busy = false;
      if (valid) close(true);
      else update(typeof failure === "function" ? failure() : failure);
    };
    const release = (event) => {
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    const press = (event) => {
      release(event);
      const code = Number(event.keyCode || 0);
      const digit = /^\d$/.test(event.key || "")
        ? event.key
        : code >= 48 && code <= 57
          ? String(code - 48)
          : "";
      if (isBackEvent(event, [27, 461, 10009])) {
        close(false);
        return;
      }
      if (digit && !event.repeat) {
        void enter(digit);
        return;
      }
      if (code === 13 && !event.repeat) {
        void enter(buttons[index].textContent);
        return;
      }
      if (code === 37 && index % 3 > 0) index -= 1;
      if (code === 39 && index % 3 < 2) index += 1;
      if (code === 38 && index >= 3) index -= 3;
      if (code === 40 && index < 9) index += 3;
      focus();
    };
    buttons.forEach((button) =>
      button.addEventListener("click", () => {
        void enter(button.textContent);
      })
    );
    window.addEventListener("keydown", press, true);
    window.addEventListener("keyup", release, true);
    update();
    focus();
  });
}
