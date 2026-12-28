// Music (fork): the Now Playing page, after Android's MusicNowPlayingScreen.kt:
// the cover, the words or the queue, and the controls. Closing it doesn't stop
// the music.
import { Music } from "../../../music/musicClient.js";
import { lineAt, timedLyrics } from "../../../music/musicLyrics.js";
import { MusicPlayer } from "../../../music/musicPlayer.js";
import { escapeHtml } from "../home/homeUtils.js";
import { formatClock } from "../nutube/formatClock.js";
import { LINE, picture } from "./musicPicture.js";

const KEY = { ENTER: 13, LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40 };
const TICK_MS = 250;
const STEP_SECONDS = 10;
const QUEUE_DRAWN = 8;
const WORDS_DRAWN = 9;
const PLAIN_DRAWN = 15;
const REPEAT_NAMES = { off: "Repeat", all: "Repeat · All", one: "Repeat · This song" };

export class MusicNowPlaying {
  constructor(host, { onClose, onArtist }) {
    this.onClose = onClose;
    this.onArtist = onArtist;
    this.panel = "words";
    this.focus = "play";
    this.queueAt = 0;
    this.wordsTop = 0;
    this.root = document.createElement("div");
    this.root.className = "nutube-player music-now";
    this.root.innerHTML = `<div class="music-now-song"></div><div class="music-now-side"></div>
      <div class="music-now-bar"></div>`;
    host.appendChild(this.root);
    this.songBox = this.root.querySelector(".music-now-song");
    this.side = this.root.querySelector(".music-now-side");
    this.bar = this.root.querySelector(".music-now-bar");
    this.stop = MusicPlayer.onChange(() => this.render());
    this.timer = setInterval(() => this.tick(), TICK_MS);
    this.render();
  }

  static press(key) {
    if (key === "toggle") MusicPlayer.toggle();
    else if (key === "play") MusicPlayer.resume();
    else if (key === "pause") MusicPlayer.pause();
    else if (key === "forward") void MusicPlayer.next();
    else if (key === "rewind") MusicPlayer.previous();
  }

  // ---- words -----------------------------------------------------------------

  /** Looked up once the length is known, which picks between versions of a song. */
  async loadWords(song, length) {
    this.wordsFor = song.id;
    this.words = null;
    this.renderSide();
    const timed = await timedLyrics(song, length).catch(() => []);
    if (this.destroyed || this.wordsFor !== song.id) return;
    if (timed.length) this.words = { timed };
    else {
      const plain = await Music.words(song.id).catch(() => "");
      if (this.destroyed || this.wordsFor !== song.id) return;
      this.words = { plain: plain ? plain.split(/\r?\n/) : [] };
    }
    this.line = -2;
    this.wordsTop = 0;
    this.renderSide();
  }

  tick() {
    const song = MusicPlayer.song();
    const { now, length } = MusicPlayer.time();
    if (song && length && this.wordsFor !== song.id) void this.loadWords(song, length);
    this.renderTime(now, length);
    if (this.panel !== "words" || !this.words?.timed) return;
    const line = lineAt(this.words.timed, now);
    if (line !== this.line) {
      this.line = line;
      this.renderSide();
    }
  }

  // ---- drawing ---------------------------------------------------------------

  buttons() {
    const { state } = MusicPlayer;
    const list = [
      { id: "shuffle", label: "Shuffle", on: state.shuffle },
      { id: "previous", label: "Previous" },
      {
        id: "play",
        label: state.status === "playing" || state.status === "loading" ? "Pause" : "Play"
      },
      { id: "next", label: "Next" },
      { id: "repeat", label: REPEAT_NAMES[state.repeat], on: state.repeat !== "off" },
      { id: "words", label: "Lyrics", on: this.panel === "words" },
      { id: "queue", label: "Queue", on: this.panel === "queue" }
    ];
    if (MusicPlayer.song()?.artistId) list.push({ id: "artist", label: "Artist" });
    return list;
  }

  render() {
    if (this.destroyed) return;
    const song = MusicPlayer.song();
    if (!song) {
      this.onClose();
      return;
    }
    const { status, message } = MusicPlayer.state;
    if (this.drawnSong !== song.id) {
      this.drawnSong = song.id;
      this.queueAt = MusicPlayer.state.index;
      if (this.wordsFor !== song.id) this.words = null;
    }
    const words = `${picture(song.image)}
      <strong>${escapeHtml(song.title)}</strong><span>${escapeHtml(song.artist)}</span>
      <em>${escapeHtml(status === "error" ? message : song.album || "")}</em>`;
    if (words !== this.songWords) {
      this.songWords = words;
      this.songBox.innerHTML = words;
    }
    this.renderSide();
    this.renderBar();
  }

  renderSide() {
    if (this.panel === "queue") {
      const { queue, index } = MusicPlayer.state;
      const top = Math.max(0, Math.min(this.queueAt - 3, queue.length - QUEUE_DRAWN));
      this.side.innerHTML = queue
        .slice(top, top + QUEUE_DRAWN)
        .map((song, i) => {
          const at = top + i;
          return `<button class="music-line${
            this.focus === "list" && at === this.queueAt ? " focused" : ""
          }${at === index ? " is-playing" : ""}" data-queue="${at}" tabindex="-1">
          <span class="music-line-image">${picture(song.image, LINE)}</span>
          <span class="music-line-words"><span>${escapeHtml(song.title)}</span><i>${escapeHtml(
            song.artist
          )}</i></span><span class="music-line-length">${escapeHtml(song.length || "")}</span></button>`;
        })
        .join("");
      return;
    }
    if (!this.words) {
      this.side.innerHTML = '<p class="music-words-note">Looking for the lyrics…</p>';
      return;
    }
    const { timed, plain } = this.words;
    if (timed) {
      const top = Math.max(0, Math.min((this.line || 0) - 3, timed.length - WORDS_DRAWN));
      this.side.innerHTML = timed
        .slice(top, top + WORDS_DRAWN)
        .map(
          (line, i) =>
            `<p class="music-words${top + i === this.line ? " is-now" : ""}">${
              escapeHtml(line.text) || "♪"
            }</p>`
        )
        .join("");
      return;
    }
    this.side.innerHTML = plain.length
      ? `<div class="music-words-plain${this.focus === "list" ? " is-focused" : ""}">${plain
          .slice(this.wordsTop, this.wordsTop + PLAIN_DRAWN)
          .map((line) => `<p>${escapeHtml(line) || "&nbsp;"}</p>`)
          .join("")}</div>`
      : '<p class="music-words-note">Nobody has added lyrics for this song.</p>';
  }

  renderBar() {
    this.bar.innerHTML = `
      <div class="nutube-seek${this.focus === "seek" ? " is-focused" : ""}">
        <span class="nutube-time"></span>
        <div class="nutube-track"><div class="nutube-played"></div></div>
        <span class="nutube-length"></span>
      </div>
      <div class="nutube-buttons">${this.buttons()
        .map(
          ({ id, label, on }) =>
            `<button class="nutube-pill${on ? " is-on" : ""}${
              this.focus === id ? " focused" : ""
            }" data-music="${id}" tabindex="-1">${escapeHtml(label)}</button>`
        )
        .join("")}</div>`;
    const { now, length } = MusicPlayer.time();
    this.renderTime(now, length);
  }

  renderTime(now, length) {
    const played = this.bar.querySelector(".nutube-played");
    if (!played) return;
    played.style.width = `${length ? Math.min(100, (now / length) * 100) : 0}%`;
    this.bar.querySelector(".nutube-time").textContent = formatClock(now);
    this.bar.querySelector(".nutube-length").textContent = length
      ? formatClock(length)
      : MusicPlayer.song()?.length || "";
  }

  // ---- the remote ------------------------------------------------------------

  press(id) {
    if (id === "play") {
      if (MusicPlayer.state.status === "loading") MusicPlayer.pause();
      else MusicPlayer.toggle();
    } else if (id === "previous") MusicPlayer.previous();
    else if (id === "next") void MusicPlayer.next();
    else if (id === "shuffle") MusicPlayer.toggleShuffle();
    else if (id === "repeat") MusicPlayer.cycleRepeat();
    else if (id === "artist") this.onArtist(MusicPlayer.song());
    else {
      this.panel = id;
      this.queueAt = MusicPlayer.state.index;
      this.render();
    }
  }

  /** Whether Up from the seek bar has somewhere to go. */
  hasList() {
    return this.panel === "queue" || (this.words?.plain?.length || 0) > PLAIN_DRAWN;
  }

  moveList(step) {
    if (this.panel === "queue") {
      const last = MusicPlayer.state.queue.length - 1;
      if (step > 0 && this.queueAt >= last) this.focus = "seek";
      else this.queueAt = Math.max(0, this.queueAt + step);
      return;
    }
    const last = this.words.plain.length - PLAIN_DRAWN;
    if (step > 0 && this.wordsTop >= last) this.focus = "seek";
    else this.wordsTop = Math.max(0, Math.min(last, this.wordsTop + step * 4));
  }

  onKeyDown(event, media) {
    if (media) {
      if (!event.repeat) MusicNowPlaying.press(media);
      return;
    }
    const code = Number(event?.keyCode || 0);
    const across = code === KEY.LEFT ? -1 : code === KEY.RIGHT ? 1 : 0;
    if (code === KEY.ENTER) {
      if (event.repeat) return;
      if (this.focus === "list" && this.panel === "queue") MusicPlayer.jump(this.queueAt);
      else this.press(this.focus === "seek" || this.focus === "list" ? "play" : this.focus);
      return;
    }
    if (this.focus === "list") {
      if (code === KEY.UP || code === KEY.DOWN) this.moveList(code === KEY.UP ? -1 : 1);
      else if (across) this.focus = "play";
    } else if (this.focus === "seek") {
      if (across) MusicPlayer.seekBy(across * STEP_SECONDS);
      else if (code === KEY.DOWN) this.focus = "play";
      else if (code === KEY.UP && this.hasList()) this.focus = "list";
    } else if (across) {
      const list = this.buttons().map((button) => button.id);
      const at = Math.max(0, list.indexOf(this.focus));
      this.focus = list[Math.max(0, Math.min(list.length - 1, at + across))];
    } else if (code === KEY.UP) this.focus = "seek";
    this.render();
  }

  onClick(target) {
    const button = target.closest?.("[data-music]");
    const row = target.closest?.("[data-queue]");
    if (button) {
      this.focus = button.dataset.music;
      this.press(this.focus);
      this.render();
    } else if (row) MusicPlayer.jump(Number(row.dataset.queue));
  }

  onBack() {
    return false;
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    this.stop();
    clearInterval(this.timer);
    this.root.remove();
  }
}
