// Focus Glow (Nuvio + IPTV): the light behind a focused collection card, in a
// color made from its name (Android CollectionCardGlow.deriveFallbackGlowColor).
// Android takes the color from the artwork when it can; a TV web page may not
// read the pixels of pictures from other sites, so the name decides here.

export function collectionGlowColor(seed) {
  let hash = 0;
  const text = String(seed || "");
  for (let i = 0; i < text.length; i += 1) hash = (hash * 31 + text.charCodeAt(i)) | 0;
  const hue = (hash >>> 0) % 360;
  // HSV with Android's saturation 0.48 and value 0.82.
  const channel = (n) => {
    const k = (n + hue / 60) % 6;
    return Math.round(255 * 0.82 * (1 - 0.48 * Math.max(0, Math.min(k, 4 - k, 1))));
  };
  return `rgba(${channel(5)}, ${channel(3)}, ${channel(1)}, 0.92)`;
}
