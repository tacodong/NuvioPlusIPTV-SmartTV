// Live TV (fork): passes YouTube's video to NuTube and Music over IPv4.
// YouTube's links only work from the address that asked for them. This helper asks
// over IPv4 (over IPv6 YouTube often wants a sign-in), but a TV with both kinds of
// address may fetch the video over IPv6 and be refused. Used by youtubeVideo.js.
var https = require("https");

var PATH = "/youtube-video?url=";
var IDLE_MS = 30000;
var agent = null;

function targetOf(requestUrl) {
  var target;
  try {
    target = require("url").parse(decodeURIComponent(requestUrl.slice(PATH.length)));
  } catch (_) {
    return null;
  }
  var allowed =
    target.protocol === "https:" &&
    /\.googlevideo\.com$/.test(String(target.hostname || "")) &&
    (!target.port || target.port === "443") &&
    !target.auth &&
    /^\/videoplayback[/?]/.test(String(target.path || ""));
  return allowed ? target : null;
}

/** Answers a request for a piece of video. False when the request is for something else. */
exports.handle = function (request, response, get) {
  if (request.method !== "GET" || request.url.indexOf(PATH) !== 0) return false;
  var target = targetOf(request.url);
  function fail(status) {
    if (response.headersSent) {
      response.destroy();
      return;
    }
    response.writeHead(status, { "Access-Control-Allow-Origin": "*" });
    response.end();
  }
  if (!target) {
    fail(403);
    return true;
  }
  if (!agent) agent = new https.Agent({ keepAlive: true, maxSockets: 6 });
  var ended = false;
  var headers = { "User-Agent": String(request.headers["user-agent"] || "") };
  if (request.headers.range) headers.Range = request.headers.range;
  var upstream = (get || https.get)(
    { hostname: target.hostname, path: target.path, family: 4, agent: agent, headers: headers },
    function (reply) {
      var kept = { "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store" };
      ["content-type", "content-length", "content-range"].forEach(function (name) {
        if (reply.headers[name]) kept[name] = reply.headers[name];
      });
      response.writeHead(reply.statusCode, kept);
      // A finished connection may already belong to the next request.
      reply.on("end", function () {
        ended = true;
      });
      reply.on("aborted", function () {
        response.destroy();
      });
      reply.pipe(response);
    }
  );
  upstream.setTimeout(IDLE_MS, function () {
    upstream.abort();
  });
  upstream.on("error", function () {
    fail(502);
  });
  response.on("close", function () {
    if (!ended) upstream.abort();
  });
  return true;
};

exports.close = function () {
  if (agent) agent.destroy();
  agent = null;
};
