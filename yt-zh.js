// YouTube timedtext -> merged-sentence bilingual subtitles. (s14)
// Adjacent caption fragments are merged into complete sentences first
// (sentence end wins; a group may span up to ~9s / 120 chars, with a
// small allowance when the next fragment completes the sentence).
// Only over-long sentences split, at fragment boundaries, so no word
// is ever dropped. Merged sentences go to the self-hosted relay on
// DediRock (Gemini first, Google fallback inside the relay marked
// with a leading dot, original text if both fail). If the relay is
// unreachable, the original timedtext is returned unchanged.
// Relay auth is by source IP (traffic routed via Reality-L), so no
// secret lives in this public script.
(function () {
  var RELAY = "http://192.236.226.48:8791/translate";
  var MAX_MS = 9000;      // preferred max display time per group
  var HARD_MS = 11000;    // allowance if it completes the sentence
  var MAX_CHARS = 120;    // preferred max English chars per group
  var HARD_CHARS = 140;
  var MAX_GAP_MS = 1200;  // silence longer than this breaks a group
  var body = $response.body;
  if (!body) return $done({});
  // Already-Chinese caption track: never spend translation quota on it.
  var reqUrl = (typeof $request !== "undefined" && $request.url) || "";
  if (/[?&](lang|tlang)=zh([-_]|&|$)/i.test(reqUrl)) return $done({});
  function looksChinese(texts) {
    var sample = texts.join(" ").slice(0, 4000);
    if (/[\u3040-\u30ff]/.test(sample)) return false; // Japanese kana
    var han = (sample.match(/[\u4e00-\u9fff]/g) || []).length;
    var latin = (sample.match(/[A-Za-z]/g) || []).length;
    return han >= 20 && han > latin;
  }

  // Chinese videos often only have an auto-generated English caption
  // track; translating it back wastes quota the moment the video opens.
  // Check the video title first: Han-dominant title -> skip entirely.
  // Lookup failure or timeout falls through to normal translation.
  function titleGate(proceed) {
    var vm = /[?&]v=([A-Za-z0-9_-]{6,})/.exec(reqUrl);
    if (!vm) return proceed();
    var oembed = "https://www.youtube.com/oembed?format=json&url=" +
      encodeURIComponent("https://www.youtube.com/watch?v=" + vm[1]);
    $httpClient.get({ url: oembed, timeout: 2 }, function (err, resp, b) {
      try {
        if (err || !resp || resp.status !== 200) throw new Error("oembed");
        var title = String(JSON.parse(b).title || "");
        if (/[\u3040-\u30ff]/.test(title)) return proceed(); // Japanese
        var han = (title.match(/[\u4e00-\u9fff]/g) || []).length;
        var latin = (title.match(/[A-Za-z]/g) || []).length;
        if (han >= 6 && han * 2 > latin) return $done({}); // Chinese video
      } catch (e) {}
      proceed();
    });
  }

  function clean(t) { return String(t || "").replace(/\s+/g, " ").trim(); }
  function sentenceEnd(t) { return /[.!?。！？]["'”’)\]]*$/.test(t); }
  function clauseEnd(t) { return /[,;:，；：]["'”’)\]]*$/.test(t); }

  // items: [{start, end, text, ref}] -> groups: [{items, text, start, end}]
  // Complete sentences stay whole. An over-long sentence is cut only at
  // punctuation (comma/semicolon/colon clause boundaries), never in the
  // middle of a clause, unless it has no punctuation at all and blows
  // past the hard cap.
  function groupItems(items) {
    var groups = [], cur = [];
    function textOf(list) { return list.map(function (x) { return x.text; }).join(" "); }
    function spanOf(list) { return list[list.length - 1].end - list[0].start; }
    function flushList(list) {
      if (!list.length) return;
      groups.push({ items: list, text: textOf(list),
                    start: list[0].start, end: list[list.length - 1].end });
    }
    function settle() {
      // Cut over-long accumulation at the last clause boundary inside it.
      while (cur.length > 1 &&
             (spanOf(cur) > MAX_MS || textOf(cur).length > HARD_CHARS) &&
             !sentenceEnd(textOf(cur))) {
        var cut = -1;
        for (var k = 0; k < cur.length - 1; k++) {
          if (clauseEnd(cur[k].text)) cut = k;
        }
        if (cut >= 0) {
          flushList(cur.slice(0, cut + 1));
          cur = cur.slice(cut + 1);
        } else if (spanOf(cur) > HARD_MS || textOf(cur).length > HARD_CHARS) {
          // No punctuation to cut at: forced cut before the last fragment.
          flushList(cur.slice(0, cur.length - 1));
          cur = cur.slice(cur.length - 1);
        } else break;
      }
    }
    items.forEach(function (it) {
      if (!cur.length) { cur = [it]; return; }
      var prev = cur[cur.length - 1];
      var gap = it.start - prev.end;
      var speakerChange = /^[-\u2013\u2014]\s/.test(it.text);
      if (sentenceEnd(textOf(cur)) || gap > MAX_GAP_MS || speakerChange) {
        flushList(cur); cur = [it]; return;
      }
      cur.push(it);
      if (sentenceEnd(it.text) &&
          spanOf(cur) <= HARD_MS && textOf(cur).length <= HARD_CHARS) {
        flushList(cur); cur = []; return;
      }
      settle();
    });
    flushList(cur);
    return groups;
  }

  function translate(texts, apply) {
    $httpClient.post(
      { url: RELAY, headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lines: texts }), timeout: 50 },
      function (err, resp, b) {
        try {
          if (err || !resp || resp.status !== 200) throw new Error("relay");
          var lines = JSON.parse(b).lines;
          if (!lines || lines.length !== texts.length) throw new Error("count");
          apply(lines.map(function (x) { return clean(x); }));
        } catch (e) {
          apply(null); // relay down: original subtitles, no error
        }
      });
  }

  var data = null;
  try { data = JSON.parse(body); } catch (e) {}

  if (data && data.events) {
    var items = [];
    data.events.forEach(function (ev, i) {
      if (!ev.segs) return;
      var t = clean(ev.segs.map(function (s) { return s.utf8 || ""; }).join(""));
      if (!t || /^(\[.*\]|\(.*\)|[\s♪♫]+)$/.test(t)) return;
      var start = ev.tStartMs || 0;
      items.push({ i: i, text: t, start: start, end: start + (ev.dDurationMs || 2000) });
    });
    if (!items.length) return $done({});
    if (looksChinese(items.map(function (x) { return x.text; }))) return $done({});
    var groups = groupItems(items);
    titleGate(function () { translate(groups.map(function (g) { return g.text; }), function (zhLines) {
      if (!zhLines) return $done({});
      groups.forEach(function (g, j) {
        var zh = zhLines[j];
        var first = data.events[g.items[0].i];
        first.tStartMs = g.start;
        var nextStart = (j + 1 < groups.length) ? groups[j + 1].start : g.end;
        // Never overlap the next group: rolling captions would stack.
        first.dDurationMs = Math.max(Math.min(g.end, nextStart) - g.start, 500);
        first.segs = [{ utf8: zh ? zh : g.text }]; // Chinese only
        for (var k = 1; k < g.items.length; k++) {
          var ev = data.events[g.items[k].i];
          ev.segs = [{ utf8: "" }];
          ev.dDurationMs = 1;
        }
      });
      $done({ body: JSON.stringify(data) });
    }); });
    return;
  }

  // srv3 XML
  var pRe = /<p\b([^>]*)>([\s\S]*?)<\/p>/g;
  var ps = [], m;
  while ((m = pRe.exec(body)) !== null) {
    var attrs = m[1];
    var tAttr = / t="(\d+)"/.exec(attrs), dAttr = / d="(\d+)"/.exec(attrs);
    var start = tAttr ? parseInt(tAttr[1], 10) : 0;
    var dur = dAttr ? parseInt(dAttr[1], 10) : 2000;
    var text = clean(m[2].replace(/<[^>]+>/g, ""));
    ps.push({ attrs: attrs, start: start, end: start + dur, text: text });
  }
  var xItems = ps.map(function (p, i) {
    return { i: i, text: p.text, start: p.start, end: p.end };
  }).filter(function (x) { return x.text && !/^(\[.*\]|\(.*\)|[\s♪♫]+)$/.test(x.text); });
  if (!xItems.length) return $done({});
  if (looksChinese(xItems.map(function (x) { return x.text; }))) return $done({});
  var xGroups = groupItems(xItems);
  titleGate(function () { translate(xGroups.map(function (g) { return g.text; }), function (zhLines) {
    if (!zhLines) return $done({});
    var esc = function (x) { return x.replace(/&/g, "&amp;").replace(/</g, "&lt;"); };
    var replacement = {}; // p index -> new markup ("" removes it)
    xGroups.forEach(function (g, j) {
      var zh = zhLines[j];
      var firstIdx = g.items[0].i;
      var attrs = ps[firstIdx].attrs;
      var xNext = (j + 1 < xGroups.length) ? xGroups[j + 1].start : g.end;
      var dur = Math.max(Math.min(g.end, xNext) - g.start, 500);
      attrs = / d="\d+"/.test(attrs)
        ? attrs.replace(/ d="\d+"/, ' d="' + dur + '"')
        : attrs + ' d="' + dur + '"';
      var content = zh ? zh : g.text; // Chinese only
      replacement[firstIdx] = "<p" + attrs + "><s>" + esc(content) + "</s></p>";
      for (var k = 1; k < g.items.length; k++) replacement[g.items[k].i] = "";
    });
    var n = -1;
    var out = body.replace(/<p\b[^>]*>[\s\S]*?<\/p>/g, function (whole) {
      n++;
      return replacement.hasOwnProperty(n) ? replacement[n] : whole;
    });
    $done({ body: out });
  }); });
})();
