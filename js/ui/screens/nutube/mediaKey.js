// NuTube and Music (fork): the play and pause buttons of a TV remote.
export function mediaKey(event) {
  const key = String(event?.key || "");
  const code = Number(event?.originalKeyCode || event?.keyCode || 0);
  if (key === "MediaPlayPause" || code === 179 || code === 10252) return "toggle";
  if (key === "MediaPlay" || code === 415) return "play";
  if (key === "MediaPause" || code === 19) return "pause";
  if (key === "MediaFastForward" || code === 417) return "forward";
  if (key === "MediaRewind" || code === 412) return "rewind";
  return "";
}
