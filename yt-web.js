// yt-web.js v3 (prepared 2026-12-21, pending LGF approval to upload).
// v2 still leaked on device. Connection records showed m.youtube.com
// navigations use /youtubei/v1/get_watch, whose response is a JSON ARRAY
// (ad keys under [0].playerResponse) — v2 only parsed bodies starting
// with "{", so array responses fell through untouched. v3 parses array
// roots too, tolerates the )]}' anti-XSSI prefix, and recognises
// window["ytInitialData"] style embedded assignments. Fail-open everywhere.

(function () {
  var body = (typeof $response !== "undefined" && $response) ? $response.body : null;
  if (!body || typeof body !== "string") { $done({}); return; }

  var AD_KEYS = {
    adPlacements: 1, playerAds: 1, adSlots: 1,
    adBreakHeartbeatParams: 1, adBreakParams: 1, adBreakRenderer: 1
  };
  var AD_RENDERERS = {
    adSlotRenderer: 1, displayAdRenderer: 1, promotedVideoRenderer: 1,
    promotedSparklesWebRenderer: 1, compactPromotedVideoRenderer: 1,
    searchPyvRenderer: 1, inFeedAdLayoutRenderer: 1,
    actionCompanionAdRenderer: 1, videoMastheadAdPrimaryVideoRenderer: 1,
    videoMastheadAdAdvertiserInfoRenderer: 1
  };

  function isAdItem(item) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return false;
    for (var k in item) {
      if (AD_RENDERERS[k]) return true;
      var v = item[k];
      if (v && typeof v === "object" && v.content && typeof v.content === "object") {
        for (var k2 in v.content) if (AD_RENDERERS[k2]) return true;
      }
    }
    return false;
  }

  function clean(node, depth) {
    if (!node || typeof node !== "object" || depth > 40) return node;
    if (Array.isArray(node)) {
      var out = [];
      for (var i = 0; i < node.length; i++) {
        if (isAdItem(node[i])) continue;
        out.push(clean(node[i], depth + 1));
      }
      return out;
    }
    for (var key in node) {
      if (AD_KEYS[key]) { delete node[key]; continue; }
      node[key] = clean(node[key], depth + 1);
    }
    return node;
  }

  // Find `marker` (e.g. "var ytInitialData = "), then scan the JSON object
  // that follows with brace counting that respects strings/escapes.
  // Returns {start, end} of the JSON text, or null.
  function findJsonAfter(text, marker) {
    var idx = text.indexOf(marker);
    if (idx < 0) return null;
    var start = text.indexOf("{", idx + marker.length);
    if (start < 0 || start - idx > marker.length + 8) return null;
    var depth = 0, inStr = false, esc = false;
    for (var i = start; i < text.length; i++) {
      var c = text.charAt(i);
      if (inStr) {
        if (esc) esc = false;
        else if (c === "\\") esc = true;
        else if (c === '"') inStr = false;
      } else if (c === '"') inStr = true;
      else if (c === "{") depth++;
      else if (c === "}") {
        depth--;
        if (depth === 0) return { start: start, end: i + 1 };
      }
    }
    return null;
  }

  function rewriteEmbedded(text, markers) {
    var changed = false;
    for (var m = 0; m < markers.length; m++) {
      try {
        var span = findJsonAfter(text, markers[m]);
        if (!span) continue;
        var raw = text.slice(span.start, span.end);
        if (raw.indexOf("adPlacements") < 0 && raw.indexOf("promoted") < 0 &&
            raw.indexOf("adSlot") < 0 && raw.indexOf("playerAds") < 0 &&
            raw.indexOf("adBreak") < 0) continue;
        var data = JSON.parse(raw);
        clean(data, 0);
        // Escape "</" so a string value can never close the script tag.
        var out = JSON.stringify(data).replace(/<\//g, "<\\/");
        text = text.slice(0, span.start) + out + text.slice(span.end);
        changed = true;
      } catch (e) { /* leave this blob untouched */ }
    }
    return changed ? text : null;
  }

  try {
    var trimmed = body.replace(/^\s+/, "");
    // Tolerate Google's )]}' anti-XSSI prefix line before the JSON.
    var prefix = "";
    var jsonText = trimmed;
    if (trimmed.indexOf(")]}'") === 0) {
      var nl = trimmed.indexOf("\n");
      if (nl >= 0) { prefix = trimmed.slice(0, nl + 1); jsonText = trimmed.slice(nl + 1); }
    }
    var first = jsonText.replace(/^\s+/, "").charAt(0);
    if (first === "{" || first === "[") {
      // youtubei JSON response. Object root for player/browse/next;
      // ARRAY root for m.youtube.com get_watch ([0].playerResponse).
      var data = JSON.parse(jsonText);
      if (!data || typeof data !== "object") { $done({}); return; }
      clean(data, 0);
      $done({ body: prefix + JSON.stringify(data) });
      return;
    }
    var rewritten = rewriteEmbedded(body, [
      "var ytInitialPlayerResponse = ",
      "var ytInitialData = ",
      "window[\"ytInitialPlayerResponse\"] = ",
      "window[\"ytInitialData\"] = ",
      "window.ytInitialPlayerResponse = ",
      "window.ytInitialData = ",
      "ytInitialPlayerResponse = ",
      "ytInitialData = "
    ]);
    if (rewritten === null) { $done({}); return; }
    $done({ body: rewritten });
  } catch (e) {
    $done({});
  }
})();
