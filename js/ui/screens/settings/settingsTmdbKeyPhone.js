// Live TV (fork): enter your own TMDB key from a phone. The TV shows a QR code for a
// page its local service serves, where the key can be pasted. The page is never sent
// the saved key; it only sends a new one to the TV.
import { checkTmdbKey, savePersonalTmdbKey } from "../../../core/tmdb/personalTmdbKey.js";
import { I18n } from "../../../i18n/index.js";
import { openPhoneConfig } from "./phoneConfigSession.js";
import { h, jq } from "./phonePages/phonePageHelpers.js";

const t = (key, params = {}, fallback = key) => I18n.t(key, params, { fallback });
// The phone gets its answer before the app reloads.
const RELOAD_DELAY_MS = 2000;

/** What to tell someone when checkTmdbKey() didn't answer "ok". */
export function tmdbKeyProblem(result) {
  if (result === "format") {
    return t(
      "tmdb_key_format",
      {},
      "Use the API Key: 32 letters (a-f) and numbers. The longer Read Access Token won't work here."
    );
  }
  return result === "invalid"
    ? t("tmdb_key_invalid", {}, "TMDB doesn't accept this key. Check it for typos.")
    : t("tmdb_key_network", {}, "Couldn't reach TMDB to check the key. Try again.");
}

export function buildTmdbKeyPage({ dirAttrs = "" } = {}) {
  const title = t("tmdb_key_title", {}, "TMDB API key");
  const placeholder = t("tmdb_key_placeholder", {}, "32 letters and numbers");
  const intro = t(
    "tmdb_key_phone_intro",
    {},
    "Paste the API Key from your TMDB account's API settings. It's saved on this TV only."
  );
  const save = t("tmdb_key_phone_save", {}, "Save to TV");
  const checking = t("tmdb_key_checking", {}, "Checking the key with TMDB...");
  const saved = t("tmdb_key_phone_saved", {}, "Saved. Nuvio is restarting on your TV.");
  const failed = t(
    "tmdb_key_phone_failed",
    {},
    "Couldn't reach the TV. Scan the code on it again."
  );
  return `<!DOCTYPE html>
<html ${dirAttrs}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${h(title)}</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; background: #000; color: #fff; font: 17px/1.5 system-ui, sans-serif; }
  main { max-width: 560px; margin: 0 auto; padding: 48px 24px; }
  h1 { margin: 0 0 8px; font-size: 26px; }
  p { margin: 0 0 24px; color: #aaa; }
  input { width: 100%; padding: 16px; border: 1px solid #555; border-radius: 14px; background: #111; color: #fff; font: 16px ui-monospace, monospace; }
  button { width: 100%; margin: 16px 0; padding: 16px; border: 0; border-radius: 100px; background: #fff; color: #000; font: 600 17px system-ui, sans-serif; }
  button:disabled { opacity: 0.5; }
  #status { color: #fff; }
</style>
</head>
<body>
<main>
<h1>${h(title)}</h1>
<p>${h(intro)}</p>
<form id="form">
<input id="key" aria-label="${h(title)}" placeholder="${h(placeholder)}" dir="ltr" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false">
<button id="save">${h(save)}</button>
</form>
<p id="status" role="status"></p>
</main>
<script>
(function () {
  var field = document.getElementById("key");
  var button = document.getElementById("save");
  var status = document.getElementById("status");
  document.getElementById("form").addEventListener("submit", function (event) {
    event.preventDefault();
    if (button.disabled) return;
    button.disabled = true;
    status.textContent = ${jq(checking)};
    fetch("/api/key", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key: field.value })
    }).then(function (response) {
      return response.json().then(function (answer) {
        if (response.ok) {
          field.value = "";
          status.textContent = ${jq(saved)};
          return;
        }
        button.disabled = false;
        status.textContent = answer.message || ${jq(failed)};
      });
    }).catch(function () {
      button.disabled = false;
      status.textContent = ${jq(failed)};
    });
  });
})();
</script>
</body>
</html>`;
}

/** Answers the phone page. A good key is saved, and the app reloads to use it. */
export async function handleTmdbKeyPhoneRequest(
  { method, path, body },
  reload = () => globalThis.location?.reload?.()
) {
  if (method !== "POST" || path !== "/api/key")
    return { status: 404, json: { error: "Not found" } };
  const key = typeof body?.key === "string" ? body.key.trim() : "";
  const result = await checkTmdbKey(key);
  if (result !== "ok") return { status: 400, json: { message: tmdbKeyProblem(result) } };
  if (!savePersonalTmdbKey(key)) {
    return {
      status: 500,
      json: { message: t("tmdb_key_not_saved", {}, "This TV couldn't save the key.") }
    };
  }
  setTimeout(reload, RELOAD_DELAY_MS);
  return { json: { status: "saved" } };
}

export function openTmdbKeyPhoneConfig(screen, returnFocusKey) {
  return openPhoneConfig(screen, {
    buildPage: buildTmdbKeyPage,
    title: t("tmdb_key_title", {}, "TMDB API key"),
    instruction: t(
      "tmdb_key_phone_instruction",
      {},
      "Scan this with a phone on the same network as the TV, then paste your key."
    ),
    returnFocusKey,
    handle: (request) => handleTmdbKeyPhoneRequest(request)
  });
}
