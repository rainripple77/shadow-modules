// TikTok comment auto-translate: intercept comment list JSON, translate text fields to zh-CN
(function(){
  var body = $response.body;
  if (!body) { $done({}); return; }
  var obj;
  try { obj = JSON.parse(body); } catch(e) { $done({}); return; }
  var texts = [];
  function walk(o){
    if (!o || typeof o !== 'object') return;
    if (Array.isArray(o)) { o.forEach(walk); return; }
    if (typeof o.text === 'string' && o.text.length > 1 && /[A-Za-z]{2,}/.test(o.text) && !/[\u4e00-\u9fff]/.test(o.text)) {
      texts.push(o);
    }
    Object.keys(o).forEach(function(k){ walk(o[k]); });
  }
  walk(obj);
  if (!texts.length) { $done({}); return; }
  var pending = texts.length;
  function finish(){
    if (--pending <= 0) $done({ body: JSON.stringify(obj) });
  }
  texts.forEach(function(o){
    var url = 'https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=zh-CN&dt=t&q=' + encodeURIComponent(o.text);
    $httpClient.get(url, function(err, resp, data){
      try {
        var r = JSON.parse(data);
        var zh = r[0].map(function(s){ return s[0]; }).join('');
        if (zh) o.text = zh + '\n' + o.text;
      } catch(e) {}
      finish();
    });
  });
})();
