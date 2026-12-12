// YouTube timedtext -> append Simplified Chinese translation (Google gtx)
(function () {
  var body = $response.body;
  if (!body) return $done({});
  var data;
  try { data = JSON.parse(body); } catch (e) {
    // srv3 XML: <p t=".." d=".."><s>text</s>...</p>
    var ps = body.match(/<p [^>]*>[\s\S]*?<\/p>/g);
    if (!ps) return $done({});
    var texts = ps.map(function(p){ return p.replace(/<[^>]+>/g,"").trim(); });
    var idx = texts.map(function(t,i){return i;}).filter(function(i){return texts[i];});
    if (!idx.length) return $done({});
    var q2 = idx.map(function(i){return texts[i];}).join("\n");
    var url2 = "https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=zh-CN&dt=t&q=" + encodeURIComponent(q2.slice(0,4000));
    $httpClient.get(url2, function(err, resp, b){
      try {
        var r = JSON.parse(b);
        var lines = r[0].map(function(x){return x[0];}).join("").split("\n");
        var n = 0;
        var out = body.replace(/<p [^>]*>[\s\S]*?<\/p>/g, function(p){
          var t = p.replace(/<[^>]+>/g,"").trim();
          if (!t) return p;
          var zh = (lines[n++]||"").trim();
          if (!zh || zh === t) return p;
          var esc=function(x){return x.replace(/&/g,"&amp;").replace(/</g,"&lt;");}; return p.replace(/<s[\s\S]*?<\/s>/g,"").replace(/<\/p>$/, "<s>" + esc(t) + "\n" + esc(zh) + "</s></p>");
        });
        $done({ body: out });
      } catch(e2){ $done({}); }
    });
    return;
  }
  if (!data.events) return $done({});
  var items = [];
  data.events.forEach(function (ev, i) {
    if (!ev.segs) return;
    var t = ev.segs.map(function (s) { return s.utf8 || ""; }).join("").trim();
    if (t && !/^[\s♪♫\[\]()]+$/.test(t)) items.push({ i: i, t: t });
  });
  if (!items.length) return $done({});
  // chunk by length
  var chunks = [], cur = [], len = 0;
  items.forEach(function (it) {
    if (len + it.t.length > 1200 && cur.length) { chunks.push(cur); cur = []; len = 0; }
    cur.push(it); len += it.t.length + 1;
  });
  if (cur.length) chunks.push(cur);
  var doneCount = 0;
  chunks.forEach(function (chunk) {
    var q = chunk.map(function (c) { return c.t; }).join("\n");
    var url = "https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=zh-CN&dt=t&q=" + encodeURIComponent(q);
    $httpClient.get(url, function (err, resp, b) {
      try {
        var r = JSON.parse(b);
        var lines = r[0].map(function (x) { return x[0]; }).join("").split("\n");
        chunk.forEach(function (c, j) {
          var zh = (lines[j] || "").trim();
          if (zh && zh !== c.t) {
            var ev = data.events[c.i];
            ev.segs.push({ utf8: "\n" + zh });
          }
        });
      } catch (e) {}
      if (++doneCount === chunks.length) $done({ body: JSON.stringify(data) });
    });
  });
})();
// XML fallback handled in yt-zh2
