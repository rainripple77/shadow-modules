// YouTube timedtext -> append Simplified Chinese line. (s7)
// All translation happens in the self-hosted relay on DediRock: Gemini
// first, Google whole-sentence fallback inside the relay (· prefix),
// original line if both fail. This script never calls Google itself.
// If the relay is unreachable, the original timedtext is returned
// unchanged, so English subtitles still load instead of erroring.
// Relay auth is by source IP (traffic routed via Reality-L), so no
// secret lives in this public script.
(function () {
  var RELAY = "http://192.236.226.48:8791/translate"; // DediRock; Shadowrocket rule routes this IP via Reality-L so source IP is the BandwagonHost exit
  var body = $response.body;
  if (!body) return $done({});

  function translate(texts, apply) {
    $httpClient.post(
      { url: RELAY, headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lines: texts }), timeout: 50 },
      function (err, resp, b) {
        try {
          if (err || !resp || resp.status !== 200) throw new Error("relay");
          var lines = JSON.parse(b).lines;
          if (!lines || lines.length !== texts.length) throw new Error("count");
          apply(lines.map(function (x) { return String(x || "").trim(); }));
        } catch (e) {
          apply(null); // relay down: keep original subtitles, no error
        }
      });
  }

  var data = null;
  try { data = JSON.parse(body); } catch (e) {}

  if (data && data.events) {
    var items = [];
    data.events.forEach(function (ev, i) {
      if (!ev.segs) return;
      var t = ev.segs.map(function (s) { return s.utf8 || ""; }).join("").trim();
      if (t && !/^[\s♪♫\[\]()]+$/.test(t)) items.push({ i: i, t: t });
    });
    if (!items.length) return $done({});
    translate(items.map(function (x) { return x.t; }), function (zhLines) {
      if (!zhLines) return $done({});
      items.forEach(function (it, j) {
        var zh = zhLines[j];
        if (zh && zh !== it.t) data.events[it.i].segs.push({ utf8: "\n" + zh });
      });
      $done({ body: JSON.stringify(data) });
    });
    return;
  }

  // srv3 XML
  var ps = body.match(/<p [^>]*>[\s\S]*?<\/p>/g);
  if (!ps) return $done({});
  var texts = ps.map(function (p) { return p.replace(/<[^>]+>/g, "").trim(); });
  var idx = texts.map(function (t, i) { return i; }).filter(function (i) { return texts[i]; });
  if (!idx.length) return $done({});
  translate(idx.map(function (i) { return texts[i]; }), function (zhLines) {
    if (!zhLines) return $done({});
    var zhByIdx = {};
    idx.forEach(function (i, j) { zhByIdx[i] = zhLines[j]; });
    var n = -1;
    var esc = function (x) { return x.replace(/&/g, "&amp;").replace(/</g, "&lt;"); };
    var out = body.replace(/<p [^>]*>[\s\S]*?<\/p>/g, function (p) {
      n++;
      var t = texts[n], zh = zhByIdx[n];
      if (!t || !zh || zh === t) return p;
      return p.replace(/<s[\s\S]*?<\/s>/g, "")
              .replace(/<\/p>$/, "<s>" + esc(t) + "\n" + esc(zh) + "</s></p>");
    });
    $done({ body: out });
  });
})();
