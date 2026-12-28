// NuTube and Music (fork): 3:07, or 1:02:03.
export function formatClock(value) {
  const seconds = Math.max(0, Math.floor(Number(value) || 0));
  const two = (number) => (number < 10 ? "0" : "") + number;
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return `${hours ? `${hours}:${two(minutes)}` : minutes}:${two(seconds % 60)}`;
}
