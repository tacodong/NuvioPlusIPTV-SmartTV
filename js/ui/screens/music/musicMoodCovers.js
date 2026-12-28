// Music (fork): Explore's mood tiles show the first cover of their page, as on
// Android (MusicExploreScreen.kt): looked up two at a time, for the tiles on screen.
import { Music } from "../../../music/musicClient.js";

const covers = new Map();
const waiting = [];
let running = 0;

export const moodCover = (mood) => covers.get(mood.id) || "";

async function run(onCover) {
  running += 1;
  while (waiting.length) {
    const mood = waiting.pop();
    const shelves = await Music.shelves(mood.browseId, mood.params).catch(() => []);
    const found = shelves.reduce((all, shelf) => all.concat(shelf.items), []);
    covers.set(mood.id, found.find((item) => item.image)?.image || "");
    onCover(mood);
  }
  running -= 1;
}

/** Forgets the tiles that were waiting, so leaving the page stops asking. */
export function wantMoodCovers(moods, onCover) {
  waiting.length = 0;
  waiting.push(...moods.filter((mood) => !covers.has(mood.id)).reverse());
  while (running < 2 && waiting.length) void run(onCover);
}
