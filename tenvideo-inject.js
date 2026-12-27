// tenvideo-inject.js v20261228a (own)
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
    var KEY = "txspInjectDone";
    var today = new Date();
    var day = today.getFullYear() + "-" + (today.getMonth() + 1) + "-" + today.getDate();
    var force = location.search.indexOf("txsp_force=1") !== -1;
    try { if (!force && localStorage.getItem(KEY) === day) return; } catch (e) {}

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
    function report(params) {
      var qs = Object.keys(params).map(function (k) {
        return k + "=" + encodeURIComponent(params[k]);
      }).join("&");
      fetch("https://vip.video.qq.com/tenvideo-sign-result?" + qs, { keepalive: true }).catch(function () {});
    }
    function done(params, markDone) {
      if (markDone) { try { localStorage.setItem(KEY, day); } catch (e) {} }
      banner(params.banner);
      delete params.banner;
      report(params);
    }
    function vipScore() {
      return fetch("https://vip.video.qq.com/rpc/trpc.query_vipinfo.vipinfo.QueryVipInfo/GetVipUserInfoH5", {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ geticon: 1, viptype: "svip|sports|nfl", platform: 5 })
      }).then(function (r) { return r.json(); })
        .then(function (j) { return j && j.score != null ? String(j.score) : ""; })
        .catch(function () { return ""; });
    }

    setTimeout(function () {
      var taskUrl = "https://vip.video.qq.com/rpc/trpc.new_task_system.task_system.TaskSystem/ReadTaskList?rpc_data=" +
        encodeURIComponent(JSON.stringify({ business_id: "1", platform: 5 }));
      fetch(taskUrl, { credentials: "include" })
        .then(function (r) { return r.text(); })
        .then(function (t) {
          var j = JSON.parse(t);
          if (!j || j.ret !== 0 || !j.task_list) {
            return done({ r: "notlogin", ret: j ? j.ret : "empty", banner: "腾讯签到: 网页未登录或登录态失效" }, false);
          }
          var task = null;
          for (var i = 0; i < j.task_list.length; i++) {
            if (j.task_list[i].task_maintitle === "VIP会员每日签到") task = j.task_list[i];
          }
          var month = j.limit_info ? (j.limit_info.month_received_score + "/" + j.limit_info.month_limit) : "";
          if (task && task.task_status) {
            return vipScore().then(function (vip) {
              done({ r: "already", vip: vip, month: month, banner: "腾讯签到: 今天已签到" }, true);
            });
          }
          return fetch("https://vip.video.qq.com/rpc/trpc.new_task_system.task_system.TaskSystem/CheckIn?rpc_data=" +
            encodeURIComponent("{}"), { credentials: "include" })
            .then(function (r) { return r.text(); })
            .then(function (t2) {
              var c = JSON.parse(t2);
              if (c.ret === 0) {
                return vipScore().then(function (vip) {
                  done({ r: "success", score: c.check_in_score, vip: vip, month: month,
                         banner: "腾讯签到成功 +" + c.check_in_score + " V力值" }, true);
                });
              }
              if (c.ret === -2002) {
                return done({ r: "already", month: month, banner: "腾讯签到: 今天已签到" }, true);
              }
              if (c.ret === -110009) {
                return done({ r: "captcha", ret: c.ret, banner: "腾讯签到: 被图形验证拦下, 请 App 手动签" }, false);
              }
              return done({ r: "fail", ret: c.ret, msg: c.msg || "", banner: "腾讯签到失败 ret=" + c.ret }, false);
            });
        })
        .catch(function (e) {
          done({ r: "fail", ret: "exception", msg: String(e && e.message || e).slice(0, 80),
                 banner: "腾讯签到: 请求异常" }, false);
        });
    }, 2500);
  }

  var inject = "<script>/*txspInject*/(" + payload.toString() + ")();</" + "script>";
  $done({ body: body.replace("</body>", inject + "</body>") });
})();
