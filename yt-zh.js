// YouTube timedtext -> append Simplified Chinese translation (Google gtx)
(function () {
  var body = $response.body;
  if (!body) return $done({});
  var data;
  try { data = JSON.parse(body); } catch (e) { return $done({}); }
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
