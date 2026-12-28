// Music (fork): the Now Playing page, after Android's MusicNowPlayingScreen.kt:
// the cover and its record, the controls, and the words, what's next or the song's
// details under them. The words can fill the page. Closing it doesn't stop the
// music.
import { Music } from "../../../music/musicClient.js";
import { lineAt, timedLyrics } from "../../../music/musicLyrics.js";
import { MusicPlayer } from "../../../music/musicPlayer.js";
import { escapeHtml } from "../home/homeUtils.js";
import { formatClock } from "../nutube/formatClock.js";
import { icon } from "../nutube/mediaTopBar.js";
import { cover } from "./musicHead.js";
import { LINE } from "./musicPicture.js";

const KEY = { ENTER: 13, LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40 };
const TICK_MS = 250;
const STEP_SECONDS = 10;
const QUEUE_DRAWN = 3;
const WORDS_DRAWN = { small: 5, large: 10 };
const PLAIN_DRAWN = { small: 6, large: 11 };
const REPEAT_NAMES = { off: "Repeat", all: "Repeat all", one: "Repeat one" };
const PANELS = [
  { id: "words", label: "Lyrics" },
  { id: "queue", label: "Up next" },
  { id: "info", label: "Info" }
];

export class MusicNowPlaying {
  constructor(host, { onClose, onArtist, onAlbum, onSettings }) {
    Object.assign(this, { onClose, onArtist, onAlbum, onSettings });
    this.panel = "words";
    this.large = false;
    this.focus = "play";
    this.queueAt = 0;
    this.wordsTop = 0;
    this.root = document.createElement("div");
    this.root.className = "nutube-player music-now";
    this.root.innerHTML = `<div class="music-now-head"></div>
      <div class="music-now-in"><div class="music-now-cover"></div><div class="music-now-details">
        <div class="music-now-song"></div><div class="music-now-bar"></div>
        <div class="music-now-panel"></div></div></div>
      <div class="music-now-large"></div>`;
    host.appendChild(this.root);
    ["head", "cover", "song", "bar", "panel", "large"].forEach((name) => {
      this[`${name}Box`] = this.root.querySelector(`.music-now-${name}`);
    });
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
    if ((!this.large && this.panel !== "words") || !this.words?.timed) return;
    const line = lineAt(this.words.timed, now);
    if (line !== this.line) {
      this.line = line;
      this.renderSide();
    }
    this.fillLine(now, length);
  }

  // ---- drawing ---------------------------------------------------------------

  /** The buttons, a line at a time: what Up and Down go through. */
  lines() {
    const { state } = MusicPlayer;
    const song = MusicPlayer.song();
    const head = [
      { id: "close", icon: "keyboard_arrow_down", label: "Close" },
      {
        id: "large",
        icon: this.large ? "fullscreen_exit" : "fullscreen",
        label: this.large ? "Exit canvas" : "Canvas lyrics",
        on: this.large
      },
      { id: "settings", icon: "settings", label: "Music settings" }
    ];
    const list = this.hasList() ? [[{ id: "list" }]] : [];
    if (this.large) return [head, ...list];
    const on = state.status === "playing" || state.status === "loading";
    return [
      head,
      song?.artistId ? [{ id: "artist" }] : [],
      song?.album && song.albumId ? [{ id: "album" }] : [],
      [
        { id: "radio", icon: "radio", label: "Radio" },
        {
          id: "shuffle",
          icon: "shuffle",
          label: state.shuffle ? "Shuffle on" : "Shuffle",
          on: state.shuffle
        },
        {
          id: "repeat",
          icon: state.repeat === "one" ? "repeat_one" : "repeat",
          label: REPEAT_NAMES[state.repeat],
          on: state.repeat !== "off"
        }
      ],
      [{ id: "seek" }],
      [
        { id: "previous", icon: "skip_previous", label: "Previous" },
        { id: "play", icon: on ? "pause" : "play_arrow", label: on ? "Pause" : "Play" },
        { id: "next", icon: "skip_next", label: "Next" }
      ],
      PANELS.map((panel) => ({ ...panel, on: this.panel === panel.id })),
      ...list
    ].filter((line) => line.length);
  }

  /** A button with its icon; `named` ones show their name too. */
  button({ id, icon: sign, label, on }, kind, named) {
    return `<button class="${kind}${on ? " is-on" : ""}${
      this.focus === id ? " focused" : ""
    }" data-music="${id}" tabindex="-1" aria-label="${escapeHtml(label)}">${sign ? icon(sign) : ""}${
      named ? `<span>${escapeHtml(label)}</span>` : ""
    }</button>`;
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
      this.queueAt = 0;
      if (this.wordsFor !== song.id) this.words = null;
      this.coverBox.innerHTML = `<i class="music-vinyl"></i>${cover(song.image)}`;
    }
    this.root.classList.toggle("is-large", this.large);
    this.root.classList.toggle("is-turning", status === "playing");
    const lines = this.lines();
    if (!lines.some((line) => line.some(({ id }) => id === this.focus)))
      this.focus = this.large ? "large" : "play";
    const [close, ...more] = lines[0];
    this.headBox.innerHTML = `${this.button(close, "music-round")}<span>NOW PLAYING</span>${more
      .map((button) => this.button(button, "music-round"))
      .join("")}`;
    const link = (id, text, opens) =>
      text
        ? `<button class="music-now-${id}${this.focus === id ? " focused" : ""}"${
            opens ? ` data-music="${id}"` : ""
          } tabindex="-1"><span>${escapeHtml(text)}</span>${opens ? icon("chevron_right") : ""}</button>`
        : "";
    this.songBox.innerHTML = `<em>PLAYING FROM NUVIO MUSIC</em><h1>${escapeHtml(song.title)}</h1>${link(
      "artist",
      song.artist,
      song.artistId
    )}${link("album", song.album, song.albumId)}${
      status === "error" ? `<p>${escapeHtml(message)}</p>` : ""
    }`;
    this.renderBar();
    this.renderSide();
  }

  renderSide() {
    this.panelBox.innerHTML = this.large ? "" : this.panelMarkup();
    this.largeBox.innerHTML = this.large ? this.wordsMarkup("large") : "";
    const { now, length } = MusicPlayer.time();
    this.fillLine(now, length);
  }

  panelMarkup() {
    if (this.panel === "words") return this.wordsMarkup("small");
    if (this.panel === "info") return this.infoMarkup();
    const next = this.upNext();
    if (!next.length)
      return `<p class="music-words-note">${
        MusicPlayer.state.repeat === "all"
          ? "The queue starts over when this ends."
          : "This is the last track in the queue."
      }</p>`;
    const top = Math.max(0, Math.min(this.queueAt - 1, next.length - QUEUE_DRAWN));
    return next
      .slice(top, top + QUEUE_DRAWN)
      .map((song, i) => {
        const at = top + i;
        return `<button class="music-line is-next${
          this.focus === "list" && at === this.queueAt ? " focused" : ""
        }" data-queue="${at}" tabindex="-1"><b class="music-line-number">${at + 1}</b>
          <span class="music-line-image">${cover(song.image, LINE)}</span>
          <span class="music-line-words"><span>${escapeHtml(song.title)}</span><i>${escapeHtml(
            song.artist
          )}</i></span><span class="music-line-length">${escapeHtml(song.length || "")}</span></button>`;
      })
      .join("");
  }

  upNext() {
    const { queue, index } = MusicPlayer.state;
    return queue.slice(index + 1);
  }

  infoMarkup() {
    const song = MusicPlayer.song();
    return [
      ["Artist", song.artist],
      ["Album", song.album || "Single"],
      ["Duration", song.length || this.lengthBox?.textContent],
      ["Source", "Streaming"]
    ]
      .filter(([, value]) => value)
      .map(
        ([name, value]) =>
          `<p class="music-info"><span>${name}</span><b>${escapeHtml(value)}</b></p>`
      )
      .join("");
  }

  wordsMarkup(size) {
    if (!this.words) return '<p class="music-words-note">Looking for the lyrics…</p>';
    const { timed, plain } = this.words;
    if (timed) {
      const at = Math.max(0, this.line || 0);
      const drawn = WORDS_DRAWN[size];
      const first = size === "large" ? at - 4 : at;
      const top = Math.max(0, Math.min(first, timed.length - drawn));
      return timed
        .slice(top, top + drawn)
        .map((line, i) => {
          const place = top + i === this.line ? " is-now" : top + i < this.line ? " is-past" : "";
          return `<p class="music-words${place}"><span>${escapeHtml(line.text) || "♪"}</span></p>`;
        })
        .join("");
    }
    if (!plain.length) return '<p class="music-words-note">No lyrics found for this track.</p>';
    return `<div class="music-words-plain${this.focus === "list" ? " focused" : ""}">${plain
      .slice(this.wordsTop, this.wordsTop + PLAIN_DRAWN[size])
      .map((line) => `<p>${escapeHtml(line) || "&nbsp;"}</p>`)
      .join("")}</div>`;
  }

  /** The line being sung fills with the theme colour, left to right, until the next one. */
  fillLine(now, length) {
    const line = this.root.querySelector(".music-words.is-now span");
    const timed = this.words?.timed;
    if (!line || !timed?.[this.line]) return;
    const start = timed[this.line].at;
    const end = timed[this.line + 1]?.at || length || start + 4;
    const share = Math.max(0, Math.min(1, (now - start) / Math.max(0.5, end - start)));
    line.style.backgroundSize = `${share * 100}% 100%, 100% 100%`;
  }

  renderBar() {
    const lines = this.lines();
    const lineOf = (id) => lines.find((line) => line.some((button) => button.id === id)) || [];
    const draw = (id, kind, named) =>
      lineOf(id)
        .map((button) => this.button(button, kind, named))
        .join("");
    this.barBox.innerHTML = `<div class="music-chips">${draw("radio", "music-now-chip", true)}</div>
      <div class="nutube-seek${this.focus === "seek" ? " is-focused" : ""}">
        <div class="nutube-track"><div class="nutube-played"></div><b class="nutube-knob"></b></div>
      </div>
      <div class="music-times"><span class="nutube-time"></span><span class="nutube-length"></span></div>
      <div class="music-transport">${draw("play", "music-round", false)}</div>
      <div class="music-tabs">${draw("words", "music-tab", true)}</div>`;
    this.lengthBox = this.barBox.querySelector(".nutube-length");
    const { now, length } = MusicPlayer.time();
    this.renderTime(now, length);
  }

  renderTime(now, length) {
    const played = this.barBox.querySelector(".nutube-played");
    if (!played) return;
    const share = length ? Math.min(100, (now / length) * 100) : 0;
    played.style.width = `${share}%`;
    this.barBox.querySelector(".nutube-knob").style.left = `${share}%`;
    this.barBox.querySelector(".nutube-time").textContent = formatClock(now);
    this.barBox.querySelector(".nutube-length").textContent = length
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
    else if (id === "radio") void MusicPlayer.radio(MusicPlayer.song());
    else if (id === "artist") this.onArtist(MusicPlayer.song());
    else if (id === "album") this.onAlbum(MusicPlayer.song());
    else if (id === "close") this.onClose();
    else if (id === "settings") this.onSettings();
    else {
      if (id === "large") this.large = !this.large;
      else this.panel = id;
      this.queueAt = 0;
      this.wordsTop = 0;
      this.render();
    }
  }

  /** Whether what's under the buttons can be moved through. */
  hasList() {
    if (!this.large && this.panel === "queue") return this.upNext().length > 0;
    return (this.large || this.panel === "words") && this.lastPlain() > 0;
  }

  lastPlain() {
    return (this.words?.plain?.length || 0) - PLAIN_DRAWN[this.large ? "large" : "small"];
  }

  /** False at the top, where Up goes back to the buttons. */
  moveList(step) {
    if (!this.large && this.panel === "queue") {
      if (step < 0 && !this.queueAt) return false;
      this.queueAt = Math.min(this.upNext().length - 1, this.queueAt + step);
      return true;
    }
    if (step < 0 && !this.wordsTop) return false;
    this.wordsTop = Math.max(0, Math.min(this.lastPlain(), this.wordsTop + step * 4));
    return true;
  }

  onKeyDown(event, media) {
    if (media) {
      if (!event.repeat) MusicNowPlaying.press(media);
      return;
    }
    const code = Number(event?.keyCode || 0);
    const across = code === KEY.LEFT ? -1 : code === KEY.RIGHT ? 1 : 0;
    const down = code === KEY.UP ? -1 : code === KEY.DOWN ? 1 : 0;
    if (code === KEY.ENTER) {
      if (event.repeat) return;
      if (this.focus === "list" && !this.large && this.panel === "queue")
        MusicPlayer.jump(MusicPlayer.state.index + 1 + this.queueAt);
      else this.press(this.focus === "seek" || this.focus === "list" ? "play" : this.focus);
      return;
    }
    if (across && this.focus === "seek") MusicPlayer.seekBy(across * STEP_SECONDS);
    else if (this.focus !== "list" || across || !down || !this.moveList(down))
      this.moveFocus(across, down);
    this.render();
  }

  moveFocus(across, down) {
    const lines = this.lines();
    const at = Math.max(
      0,
      lines.findIndex((line) => line.some(({ id }) => id === this.focus))
    );
    const ids = (line) => line.map(({ id }) => id);
    if (across) {
      const line = ids(lines[at]);
      const next = line.indexOf(this.focus) + across;
      this.focus = line[Math.max(0, Math.min(line.length - 1, next))];
      return;
    }
    const line = lines[Math.max(0, Math.min(lines.length - 1, at + down))];
    if (!down || line === lines[at]) return;
    // Into the middle of the playing buttons, and onto the tab that's open.
    this.focus = ids(line).includes("play")
      ? "play"
      : (
          (this.large ? null : line.find((button) => button.on && button.id === this.panel)) ||
          line[0]
        ).id;
  }

  onClick(target) {
    const button = target.closest?.("[data-music]");
    const row = target.closest?.("[data-queue]");
    if (button) {
      this.focus = button.dataset.music;
      this.press(this.focus);
      if (!this.destroyed) this.render();
    } else if (row) MusicPlayer.jump(MusicPlayer.state.index + 1 + Number(row.dataset.queue));
  }

  /** Back makes the words small again first. */
  onBack() {
    if (this.large) {
      this.large = false;
      this.render();
      return true;
    }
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
