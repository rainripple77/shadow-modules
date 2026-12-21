// YouTube timedtext -> append Simplified Chinese line.
// Primary: self-hosted LLM relay on DediRock (context-aware translation).
// Any relay failure/timeout/mismatch falls back to Google gtx (current behaviour),
// so subtitles always appear. Relay auth is by source IP (traffic routed via
// Reality-L), so no secret lives in this public script.
(function () {
  var RELAY = "http://192.236.226.48:8791/translate"; // DediRock; Shadowrocket rule routes this IP via Reality-L so source IP is the BandwagonHost exit
  var body = $response.body;
  if (!body) return $done({});

  function googleFallback(texts, apply) {
    // Merge lines into whole sentences before Google, like Immersive
    // Translate, then split the translation back across the lines.
    var groups = [], cur = [];
    texts.forEach(function (t, i) {
      cur.push(i);
      if (/[.!?。！？]["')\]]?$/.test(t.trim()) || cur.length >= 4) { groups.push(cur); cur = []; }
    });
    if (cur.length) groups.push(cur);
    var chunks = [], ccur = [], len = 0;
    groups.forEach(function (g) {
      var glen = g.reduce(function (a, i) { return a + texts[i].length + 1; }, 0);
      if (len + glen > 1200 && ccur.length) { chunks.push(ccur); ccur = []; len = 0; }
      ccur.push(g); len += glen;
    });
    if (ccur.length) chunks.push(ccur);
    var out = new Array(texts.length), done = 0;
    if (!chunks.length) return apply(out);
    chunks.forEach(function (gs) {
      var q = gs.map(function (g) { return g.map(function (i) { return texts[i]; }).join(" "); }).join("\n");
      var url = "https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=zh-CN&dt=t&q=" + encodeURIComponent(q);
      $httpClient.get(url, function (err, resp, b) {
        try {
          var r = JSON.parse(b);
          var lines = r[0].map(function (x) { return x[0]; }).join("").split("\n");
          gs.forEach(function (g, j) {
            var zh = (lines[j] || "").trim();
            if (!zh) return;
            if (g.length === 1) { out[g[0]] = "·" + zh; return; }
            var total = g.reduce(function (a, i) { return a + texts[i].length; }, 0), pos = 0;
            g.forEach(function (i, k) {
              if (k === g.length - 1) { out[i] = "·" + zh.slice(pos); return; }
              var cut = Math.round(zh.length * (g.slice(0, k + 1).reduce(function (a, x) { return a + texts[x].length; }, 0) / total));
              var fwd = cut; while (fwd < zh.length && !"，。；、".includes(zh[fwd - 1])) fwd++;
              if (fwd - cut <= 6) cut = fwd;
              cut = Math.min(cut, zh.length - (g.length - k - 1));
              out[i] = "·" + zh.slice(pos, cut).trim(); pos = cut;
            });
          });
        } catch (e) {}
        if (++done === chunks.length) apply(out);
      });
    });
  }

  function translate(texts, apply) {
    $httpClient.post(
      { url: RELAY, headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lines: texts }), timeout: 25 },
      function (err, resp, b) {
        try {
          if (err || !resp || resp.status !== 200) throw new Error("relay");
          var lines = JSON.parse(b).lines;
          if (!lines || lines.length !== texts.length) throw new Error("count");
          apply(lines.map(function (x) { return String(x || "").trim(); }));
        } catch (e) {
          googleFallback(texts, apply);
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
