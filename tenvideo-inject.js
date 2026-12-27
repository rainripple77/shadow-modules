// tenvideo-inject.js v20261228b (own)
// 腾讯视频签到·页面注入版: 不重放任何凭据。
// 原理: 会员页(film.video.qq.com/x/grade/)在 Safari/App WebView 里打开时,
// 页面自己的登录态由腾讯自己刷新、出口是国内 IP; 本脚本往页面注入一小段 JS,
// 用页面会话调 ReadTaskList + CheckIn, 结果经 tenvideo-sign-result 回报弹通知。
// 2026-12-28 实测背景: NewRefresh 请求体重放即 errcode=1110001, 美国出口 CheckIn 必图形验证。

(function () {
  var url = (typeof $request !== "undefined" && $request && $request.url) || "";

  // ---- 分支1: 结果回报 -> 弹通知, 本地 mock 204 ----
  if (url.indexOf("tenvideo-sign-result") !== -1) {
    var q = {};
    var qs = url.split("?")[1] || "";
    qs.split("&").forEach(function (kv) {
      var i = kv.indexOf("=");
      if (i > 0) q[kv.slice(0, i)] = decodeURIComponent(kv.slice(i + 1));
    });
    var title = "腾讯视频签到";
    var sub = "", body = "";
    if (q.r === "success") { sub = "签到成功 +" + (q.score || "?") + " V力值"; }
    else if (q.r === "already") { sub = "今天已签到"; }
    else if (q.r === "captcha") { sub = "被图形验证拦下"; body = "去腾讯视频 App 会员中心手动签一次"; }
    else if (q.r === "notlogin") { sub = "网页未登录"; body = "在 Safari 打开腾讯视频登录一次再试"; }
    else { sub = "签到失败"; body = "ret=" + (q.ret || "?") + " " + (q.msg || ""); }
    if (q.vip) body = (body ? body + " · " : "") + "V力值 " + q.vip + (q.month ? " · 本月 " + q.month : "");
    try { $notification.post(title, sub, body); } catch (e) {}
    try { $persistentStore.write(JSON.stringify({ t: Date.now(), q: q }), "txspInjectLast"); } catch (e) {}
    $done({ response: { status: 204, headers: { "Content-Type": "text/plain" }, body: "" } });
    return;
  }

  // ---- 分支2: 会员页 HTML 注入 ----
  var body = (typeof $response !== "undefined" && $response) ? $response.body : null;
  if (!body || typeof body !== "string" || body.indexOf("</body>") === -1) { $done({}); return; }
  if (body.indexOf("txspInject") !== -1) { $done({}); return; }

  function payload() {
    // 触发版: 页面打开后等抓取脚本拿到新凭据(NewRefresh/ReadTaskList),
    // 再请求触发地址, 由老脚本(tenvideo-sign-h)在隧道里刷新+签到。
    // 不在这里直接调 CheckIn: 网页会话直签会被图形验证拦(2026-12-28 实测),
    // 老脚本用 App Cookie 签则正常(LGF 实测, 前提是当天现抓凭据)。
    var KEY = "txspTriggerAt";
    try {
      var last = Number(localStorage.getItem(KEY) || 0);
      if (Date.now() - last < 5 * 60 * 1000) return;
      localStorage.setItem(KEY, String(Date.now()));
    } catch (e) {}
    function banner(text) {
      try {
        var d = document.createElement("div");
        d.textContent = text;
        d.style.cssText = "position:fixed;left:12px;right:12px;bottom:24px;z-index:99999;" +
          "background:rgba(20,20,20,.88);color:#fff;padding:10px 14px;border-radius:10px;" +
          "font-size:14px;text-align:center;pointer-events:none";
        document.body.appendChild(d);
        setTimeout(function () { d.remove(); }, 6000);
      } catch (e) {}
    }
    setTimeout(function () {
      fetch("https://vip.video.qq.com/tenvideo-sign-trigger", { keepalive: true })
        .then(function () { banner("腾讯签到: 已触发, 等通知结果"); })
        .catch(function () { banner("腾讯签到: 触发请求异常"); });
    }, 8000);
  }

  var inject = "<script>/*txspInject*/(" + payload.toString() + ")();</" + "script>";
  $done({ body: body.replace("</body>", inject + "</body>") });
})();
