// Music (fork): covers. Google turns some away when many are asked for at once, so
// they're asked for in the sizes YouTube Music uses (which it keeps ready), without
// saying which page wants them, and once more if one doesn't come.
import { escapeAttribute } from "../home/homeUtils.js";

export const LINE = 120;
export const CARD = 544;
const AGAIN_MS = 1500;
const MOST_TRIES = 3;

export function sized(url, size) {
  return String(url || "")
    .replace(/=w\d+-h\d+/, `=w${size}-h${size}`)
    .replace(/=s\d+/, `=s${size}`);
}

export function picture(url, size = CARD) {
  return url
    ? `<img src="${escapeAttribute(sized(url, size))}" alt="" referrerpolicy="no-referrer" />`
    : "";
}

/** Listen with this for "error", capturing: pictures don't pass their errors up. */
export function tryPictureAgain(event) {
  const image = event.target;
  if (image?.tagName !== "IMG") return;
  const tries = Number(image.dataset.tries || 0) + 1;
  if (tries >= MOST_TRIES) return;
  image.dataset.tries = String(tries);
  setTimeout(() => {
    const { src } = image;
    if (!image.isConnected) return;
    image.removeAttribute("src");
    image.src = src;
  }, AGAIN_MS * tries);
}
