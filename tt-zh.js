// TikTok comment translate v2: batch, timeout-safe
(function(){
  var done=false;
  function out(b){ if(!done){done=true; $done(b?{body:b}:{});} }
  setTimeout(function(){ out(null); }, 8000);
  var body=$response.body; if(!body) return out(null);
  var obj; try{obj=JSON.parse(body);}catch(e){return out(null);}
  var items=[];
  (function walk(o){
    if(!o||typeof o!=='object')return;
    if(Array.isArray(o)){o.forEach(walk);return;}
    if(typeof o.text==='string'&&o.text.length>1&&/[A-Za-z]{2,}/.test(o.text)&&!/[\u4e00-\u9fff]/.test(o.text))items.push(o);
    Object.keys(o).forEach(function(k){walk(o[k]);});
  })(obj);
  items=items.slice(0,20);
  if(!items.length)return out(null);
  var q=items.map(function(o){return o.text.replace(/\n/g,' ');}).join('\n@@@\n');
  var url='https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=zh-CN&dt=t&q='+encodeURIComponent(q);
  $httpClient.get(url,function(err,resp,data){
    try{
      var r=JSON.parse(data);
      var zh=r[0].map(function(s){return s[0];}).join('');
      var parts=zh.split('@@@');
      items.forEach(function(o,i){ var z=(parts[i]||'').trim(); if(z)o.text=z+'\n'+o.text; });
      out(JSON.stringify(obj));
    }catch(e){ out(null); }
  });
})();
