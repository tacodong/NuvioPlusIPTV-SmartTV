import { withResolvedTrailerSource } from "../../../../core/media/trailerApi.js";
import {
  attachTrailerVideoSource,
  detachTrailerVideoSource
} from "../../../../core/media/trailerVideoSource.js";
import { NuvioDialog } from "../../../components/nuvioDialog.js";
import {
  buildInlineYoutubePlayerUrl,
  detailTrailerCaptionOptions
} from "../../detail/metaDetailsScreenHelpers-06-build-youtube-embed-url.js";

export async function playReplay(row, host, stillHere) {
  const source = row.ytId
    ? await withResolvedTrailerSource({ kind: "youtube", ytId: row.ytId }, { title: row.title })
    : { kind: "video", url: row.url };
  if (!stillHere()) return;

  const media = document.createElement("div");
  media.className = "sports-replay-media";
  let frame;
  let video;
  let timer;
  let stopped = false;
  const stop = () => {
    stopped = true;
    clearTimeout(timer);
    frame?.remove();
    if (video) {
      detachTrailerVideoSource(video);
      video.pause();
      video.removeAttribute("src");
      video.load();
    }
    if (stillHere()) host.render();
  };
  const dialog = new NuvioDialog({
    title: row.title,
    widthVw: 72,
    usePlatformDefaultWidth: false,
    content: media,
    onDismiss: stop,
    suppressEnterUntilKeyUp: true,
    buttons: [
      {
        key: "close",
        label: "Close",
        onAction: () => {
          stop();
          dialog.destroy();
        }
      }
    ],
    onKey(key) {
      if (!video || video.readyState < 1 || (!key.isLeft && !key.isRight)) return false;
      video.currentTime = Math.max(
        0,
        Math.min(video.duration || Infinity, video.currentTime + (key.isRight ? 10 : -10))
      );
      return true;
    }
  });
  dialog.mount();
  if (source.kind === "youtube") {
    frame = document.createElement("iframe");
    frame.title = row.title;
    frame.tabIndex = -1;
    frame.setAttribute("allow", "autoplay; encrypted-media");
    frame.setAttribute("referrerpolicy", "origin-when-cross-origin");
    frame.src = buildInlineYoutubePlayerUrl(row.ytId, detailTrailerCaptionOptions());
    media.appendChild(frame);
    return;
  }

  const urls = row.ytId ? [source.url] : row.urls;
  let index = 0;
  video = document.createElement("video");
  video.autoplay = true;
  video.controls = true;
  video.tabIndex = -1;
  video.setAttribute("playsinline", "");
  // Keep remote focus with the overlay (pointer users can still use the controls).
  video.addEventListener("playing", () => clearTimeout(timer));
  const next = () => {
    clearTimeout(timer);
    if (stopped) return;
    const url = urls[index++];
    if (!url) {
      detachTrailerVideoSource(video);
      media.textContent = "This video is unavailable.";
      return;
    }
    attachTrailerVideoSource(video, url);
    timer = setTimeout(next, 8000);
  };
  video.addEventListener("error", next);
  media.appendChild(video);
  next();
}
