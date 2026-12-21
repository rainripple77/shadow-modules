// yt-web.js v13 (2026-12-21). First-screen HTML embeds data with hex-escaped
// quotes; rename ad keys/renderers in both literal and escaped forms.
// v5 device result: homepage first sponsored item only on first open;
// navigating away and back (browse JSON) is clean. So first-screen HTML
// embedded data is not being cleaned — its embedding format may not be
// an assignment our finder recognises (some pages carry the JSON in a
// dedicated script element). v6 adds a format-agnostic fallback for
// HTML: rename every ad key/renderer name in the raw text, same trick
// as the get_watch path. Fail-open everywhere.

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
    linearAdSequenceRenderer: 1, adPlacementRenderer: 1,
    brandVideoSingletonRenderer: 1, brandVideoShelfRenderer: 1,
    bannerPromoRenderer: 1, statementBannerRenderer: 1,
    adBreakServiceRenderer: 1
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
      if (AD_KEYS[key] || AD_RENDERERS[key]) { delete node[key]; continue; }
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
    "mastheadAd", "instreamVideoAd", "linearAdSequence", "adPlacement",
    "brandVideo", "bannerPromo", "statementBanner"];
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
      var url = (typeof $request !== "undefined" && $request && $request.url) || "";
      if (/\/youtubei\/v1\/(get_watch|player)(\?|$)/.test(url)) {
        // Video-start path: rename ad keys in the raw text. No parse,
        // no stringify, near-zero added delay. Player treats renamed
        // keys as absent, same as deleted.
        var renamed = jsonText.replace(
          /"(adPlacements|playerAds|adSlots|adBreakHeartbeatParams|adBreakParams|adBreakRenderer)"/g,
          '"no_$1"');
        if (renamed === jsonText) { $done({}); return; }
        $done({ body: prefix + renamed });
        return;
      }
      var data = JSON.parse(jsonText);
      if (!data || typeof data !== "object") { $done({}); return; }
      data = clean(data, 0);
      $done({ body: prefix + JSON.stringify(data) });
      return;
    }
    var rewritten = rewriteEmbedded(body, [
      "ytInitialPlayerResponse",
      "ytInitialData"
    ]);
    var html = (rewritten === null) ? body : rewritten;
    // Format-agnostic fallback: whatever way the first-screen JSON is
    // embedded, renaming ad keys/renderers in the raw HTML makes the
    // client skip them. Covers script-element JSON our finder misses.
    var adName = "(adSlotRenderer|inFeedAdLayoutRenderer|displayAdRenderer|promotedVideoRenderer|promotedSparklesWebRenderer|searchPyvRenderer|actionCompanionAdRenderer|mastheadAdRenderer|instreamVideoAdRenderer|linearAdSequenceRenderer|adPlacements|playerAds|adSlots|adBreakHeartbeatParams|adBreakParams)";
    var renamedHtml = html.replace(new RegExp('"' + adName + '"', "g"), '"no_$1"');
    renamedHtml = renamedHtml.replace(new RegExp("\\\\x22" + adName + "\\\\x22", "g"), "\\x22no_$1\\x22");
    var inject = "<script>(function(){try{Object.defineProperty(document,'hidden',{get:function(){return false;}});Object.defineProperty(document,'visibilityState',{get:function(){return 'visible';}});document.addEventListener('visibilitychange',function(e){e.stopImmediatePropagation();},true);document.addEventListener('webkitvisibilitychange',function(e){e.stopImmediatePropagation();},true);}catch(e){}})();<\/script>";
    if (renamedHtml.indexOf("</head>") >= 0) {
      renamedHtml = renamedHtml.replace("</head>", inject + "</head>");
    } else {
      renamedHtml = inject + renamedHtml;
    }
    $done({ body: renamedHtml });
  } catch (e) {
    $done({});
  }
})();
