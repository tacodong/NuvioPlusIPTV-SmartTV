// Text cut out of a playlist or guide download. The TV's JavaScript engine
// keeps the whole download in memory for as long as any piece cut from it is in
// use, so a guide's titles could hold on to every byte of the guide. keep()
// returns the same text on its own, and the same copy when it comes up again:
// group names, repeats of a show and channel logos come up over and over.
//
// Make one per download and let it go afterwards.

// Shorter pieces are always copied by the engine, never cut.
const CUT_LENGTH = 13;

export function createTextPool() {
  const kept = new Map();
  return function keep(text) {
    if (typeof text !== "string" || !text) return text;
    const known = kept.get(text);
    if (known !== undefined) return known;
    const own = text.length < CUT_LENGTH ? text : JSON.parse(JSON.stringify(text));
    kept.set(own, own);
    return own;
  };
}

// Gives channels text of their own, so the download they came from can go.
export function ownChannelText(channels) {
  const keep = createTextPool();
  channels.forEach((channel) => {
    channel.name = keep(channel.name);
    channel.url = keep(channel.url);
    if (channel.number) channel.number = keep(channel.number);
  });
  return shareChannelText(channels);
}

// A saved channel list comes back with a separate copy of every group name.
export function shareChannelText(channels) {
  const keep = createTextPool();
  (channels || []).forEach((channel) => {
    if (channel.group) channel.group = keep(channel.group);
    if (channel.logo) channel.logo = keep(channel.logo);
    if (channel.tvgId) channel.tvgId = keep(channel.tvgId);
    if (channel.catchup) {
      if (channel.catchup.type) channel.catchup.type = keep(channel.catchup.type);
      if (channel.catchup.source) channel.catchup.source = keep(channel.catchup.source);
    }
  });
  return channels;
}
