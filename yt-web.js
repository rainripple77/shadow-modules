// yt-web.js — uploaded 2026-12-21 for on-device testing (prepared 2026-12-14)
// Shadowrocket http-response script for YouTube *web* (www/m.youtube.com).
// Strips ad scheduling fields and ad renderer items from youtubei JSON
// responses. Fail-open: any parse/shape problem returns the body untouched.
(function () {
  var body = (typeof $response !== "undefined" && $response) ? $response.body : null;
  if (!body || typeof body !== "string") { $done({}); return; }

  var AD_KEYS = {
    adPlacements: 1,
    playerAds: 1,
    adSlots: 1,
    adBreakHeartbeatParams: 1,
    adBreakParams: 1
  };
  // Array items whose sole/wrapping renderer is an ad unit get dropped.
  var AD_RENDERERS = {
    adSlotRenderer: 1,
    displayAdRenderer: 1,
    promotedVideoRenderer: 1,
    promotedSparklesWebRenderer: 1,
    compactPromotedVideoRenderer: 1,
    searchPyvRenderer: 1,
    inFeedAdLayoutRenderer: 1,
    actionCompanionAdRenderer: 1,
    videoMastheadAdPrimaryVideoRenderer: 1,
    videoMastheadAdAdvertiserInfoRenderer: 1
  };

  function isAdItem(item) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return false;
    for (var k in item) {
      if (AD_RENDERERS[k]) return true;
      // richItemRenderer / richSectionRenderer wrapping an ad renderer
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

  try {
    var data = JSON.parse(body);
    if (!data || typeof data !== "object") { $done({}); return; }
    clean(data, 0);
    $done({ body: JSON.stringify(data) });
  } catch (e) {
    $done({});
  }
})();
