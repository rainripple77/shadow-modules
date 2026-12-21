// yt-web.js v4 DRAFT (prepared 2026-12-21 in private work, NOT uploaded;
// upload only after LGF reports v3 device results and approves).
// v3 fixed get_watch array responses. Auditing v3 found two remaining
// HTML-path edge leaks, both reproduced in synthetic tests:
//  1. rewriteEmbedded's token pre-check only looked for adPlacements /
//     promoted / adSlot / playerAds / adBreak, so an embedded blob whose
//     only ad marker is e.g. inFeedAdLayoutRenderer or displayAdRenderer
//     was skipped untouched.
//  2. Embedded markers required exact " = " spacing, so
//     window["ytInitialData"]={...} (no spaces) was not recognised.
// v4 widens the token list and matches assignment markers with flexible
// spacing/quotes. Fail-open everywhere, same as v3.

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
    videoMastheadAdAdvertiserInfoRenderer: 1,
    promotedSparklesTextSearchRenderer: 1, instreamVideoAdRenderer: 1,
    linearAdSequenceRenderer: 1, adPlacementRenderer: 1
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

  // Find an assignment of `name` (var ytInitialData = {...},
  // window.ytInitialData={...}, window["ytInitialData"] = {...}, bare
  // ytInitialData = {...}; spacing flexible), then scan the JSON object
  // that follows with brace counting that respects strings/escapes.
  // Returns {start, end} of the JSON text, or null.
  function findJsonAfter(text, name) {
    var re = new RegExp(
      "(?:var\\s+|window\\s*\\.\\s*|window\\s*\\[\\s*[\"']|\\b)" +
      name + "(?:[\"']\\s*\\])?\\s*=\\s*\\{");
    var m = re.exec(text);
    if (!m) return null;
    var start = m.index + m[0].length - 1;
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

  var AD_TOKENS = ["adPlacements", "promoted", "adSlot", "playerAds",
    "adBreak", "inFeedAd", "displayAd", "searchPyv", "actionCompanionAd",
    "mastheadAd", "instreamVideoAd", "linearAdSequence", "adPlacement"];
  function rewriteEmbedded(text, names) {
    var changed = false;
    for (var m = 0; m < names.length; m++) {
      try {
        var span = findJsonAfter(text, names[m]);
        if (!span) continue;
        var raw = text.slice(span.start, span.end);
        var hasAd = false;
        for (var t = 0; t < AD_TOKENS.length; t++) {
          if (raw.indexOf(AD_TOKENS[t]) >= 0) { hasAd = true; break; }
        }
        if (!hasAd) continue;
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
      // Fast path: no ad token anywhere -> nothing to delete, skip the
      // parse/stringify round-trip (device reported seconds of lag).
      var anyAd = false;
      for (var t2 = 0; t2 < AD_TOKENS.length; t2++) {
        if (jsonText.indexOf(AD_TOKENS[t2]) >= 0) { anyAd = true; break; }
      }
      if (!anyAd && jsonText.indexOf("AdRenderer") < 0) { $done({}); return; }
      var data = JSON.parse(jsonText);
      if (!data || typeof data !== "object") { $done({}); return; }
      clean(data, 0);
      $done({ body: prefix + JSON.stringify(data) });
      return;
    }
    var rewritten = rewriteEmbedded(body, [
      "ytInitialPlayerResponse",
      "ytInitialData"
    ]);
    if (rewritten === null) { $done({}); return; }
    $done({ body: rewritten });
  } catch (e) {
    $done({});
  }
})();
