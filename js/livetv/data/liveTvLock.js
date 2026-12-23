// Local parental controls. Unlocked entries stay open only until the app restarts.
import { LocalStore } from "../../core/storage/localStore.js";
import { LiveTvChannelPrefs } from "./liveTvChannelPrefs.js";

const KEY = "nuvioIptv.liveTvPin.v1";
const VALID_PIN = /^\d{4}$/;
const unlocked = new Set();
let revision = -1;
let record;
let failures = 0;
let retryAt = 0;
let pending = false;
const hex = (bytes) =>
  Array.prototype.map.call(bytes, (byte) => `0${byte.toString(16)}`.slice(-2)).join("");
const keyFor = (sourceId, kind, id) => JSON.stringify([sourceId, kind, id]);
function read() {
  const next = LocalStore.revision(KEY);
  if (next !== revision) {
    record = LocalStore.get(KEY);
    revision = next;
  }
  return record;
}
async function hash(pin, salt) {
  const subtle = globalThis.crypto?.subtle;
  const input = Uint8Array.from(pin.split(""), (char) => char.charCodeAt(0));
  const bytes = Uint8Array.from(salt.match(/../g), (pair) => parseInt(pair, 16));
  const key = await subtle.importKey("raw", input, "PBKDF2", false, ["deriveBits"]);
  return hex(
    new Uint8Array(
      await subtle.deriveBits(
        { name: "PBKDF2", hash: "SHA-256", salt: bytes, iterations: 100000 },
        key,
        256
      )
    )
  );
}
export function hasPin() {
  return Boolean(read()?.hash);
}
export async function setPin(pin) {
  if (hasPin() || pending || !VALID_PIN.test(pin)) return false;
  pending = true;
  try {
    const salt = hex(globalThis.crypto.getRandomValues(new Uint8Array(16)));
    const digest = await hash(pin, salt);
    LocalStore.set(KEY, { salt, hash: digest });
    unlocked.clear();
    return read()?.hash === digest;
  } catch (_) {
    return false;
  } finally {
    pending = false;
  }
}
export async function verify(pin) {
  const current = read();
  if (!current || pending || Date.now() < retryAt || !VALID_PIN.test(pin)) return false;
  pending = true;
  try {
    const result = await hash(pin, current.salt);
    let difference = result.length ^ current.hash.length;
    for (let i = 0; i < result.length; i += 1)
      difference |= result.charCodeAt(i) ^ current.hash.charCodeAt(i);
    if (difference === 0) {
      failures = 0;
      retryAt = 0;
      return true;
    }
    failures += 1;
    if (failures >= 3) retryAt = Date.now() + Math.min(30000, 1000 * Math.pow(2, failures - 3));
    return false;
  } catch (_) {
    return false;
  } finally {
    pending = false;
  }
}
export async function clearPin(currentPin) {
  if (!(await verify(currentPin))) return false;
  LocalStore.remove(KEY);
  unlocked.clear();
  return !hasPin();
}
export function setLocked(sourceId, kind, id, on) {
  if (!sourceId || !id || !["channels", "groups"].includes(kind) || (on && !hasPin())) return;
  unlocked.delete(keyFor(sourceId, kind, id));
  LiveTvChannelPrefs.update(sourceId, kind, id, { locked: Boolean(on) });
}
function targets(sourceId, channel) {
  const list = [["groups", channel.group || "Other"]];
  if (channel.id) list.push(["channels", channel.originalId || channel.id]);
  return list.filter(([kind, id]) => LiveTvChannelPrefs.get(sourceId, kind, id).locked === true);
}
export function isLocked(sourceId, channel) {
  return Boolean(
    sourceId &&
    channel &&
    hasPin() &&
    targets(sourceId, channel).some(([kind, id]) => !unlocked.has(keyFor(sourceId, kind, id)))
  );
}
export async function unlock(sourceId, channel, pin) {
  if (!isLocked(sourceId, channel)) return true;
  if (!(await verify(pin))) return false;
  targets(sourceId, channel).forEach(([kind, id]) => unlocked.add(keyFor(sourceId, kind, id)));
  return true;
}
