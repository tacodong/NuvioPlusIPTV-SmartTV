// XtreamLineup.kt: take order/display metadata from M3U, transport from the login.
const nameKey = (name) =>
  String(name || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
function put(map, key, channel) {
  if (!key) return;
  if (!map.has(key)) map.set(key, channel);
  else if (map.get(key)?.streamId !== channel.streamId) map.set(key, null);
}

export function applyXtreamLineup(entries, channels, source) {
  const streams = new Map();
  const ids = new Map();
  const names = new Map();
  channels.forEach((channel) => {
    streams.set(String(channel.streamId), channel);
    put(ids, String(channel.tvgId || "").trim(), channel);
    put(names, nameKey(channel.name), channel);
  });
  const selected = [];
  const used = new Map();
  let nextNumber = 1;
  let server;
  try {
    server = new URL(source.server);
  } catch (_) {
    /* Name and guide ID can still match. */
  }
  entries.forEach((entry) => {
    let provider;
    try {
      const link = new URL(entry.url);
      if (/\/(?:movie|series)\//i.test(link.pathname)) return;
      const bits = link.pathname.split("/").filter(Boolean);
      const live = /^(\d+)(?:\.(?:ts|m3u8))?$/i.exec(bits[bits.length - 1] || "");
      const sameLogin =
        bits.length >= 3 &&
        decodeURIComponent(bits[bits.length - 3]) === source.username &&
        decodeURIComponent(bits[bits.length - 2]) === source.password;
      const sameServer =
        server?.host === link.host &&
        link.pathname.startsWith(`${server.pathname.replace(/\/$/, "")}/`);
      if (live && (sameLogin || sameServer)) provider = streams.get(live[1]);
    } catch (_) {
      /* Fall back to guide ID / label. */
    }
    provider =
      provider ||
      ids.get(String(entry.tvgId || "").trim()) ||
      names.get(nameKey(entry.name)) ||
      names.get(nameKey(entry.tvgName));
    if (!provider) return;
    const count = (used.get(provider.id) || 0) + 1;
    used.set(provider.id, count);
    const number = Number(entry.number) || nextNumber;
    nextNumber = Math.max(nextNumber, number) + 1;
    selected.push({
      ...provider,
      id: count > 1 ? `${provider.id}|lineup#${count}` : provider.id,
      number: String(number),
      group: entry.group || "Uncategorized",
      name: entry.name,
      logo: entry.logo || provider.logo,
      tvgId: entry.tvgId || provider.tvgId
    });
  });
  return selected;
}
