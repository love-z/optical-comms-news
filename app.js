/* ============================================================
   应用逻辑：渲染 / 路由 / 归档 / 隐形水印
   v3 布局改版：头版 Hero + 右侧热榜 rail + 栏目集群 + 图文信息流
   （参考 36氪 / 虎嗅 / TechCrunch / The Verge 首页范式）
   v4 快讯机制：type "flash" 每日链接盘点——
   · 快讯只占固定栏目位（首页 Hero 下快讯条），不进头版、不进热榜、
     不参与上一期/下一期，主刊权重不受影响；
   · 快讯详情页为链接目录模板（带编辑点评 + 水印），出口指回当日主刊；
   · 日刊/周刊/月刊详情页自动挂“同期快讯”回链；
   · 信息流按日期分桶，同一天多篇时收进同一个日期章。
   v5 阅读量：详情页标题下挂一行"本文阅读量"——
   · 数据源为 Abacus 公共计数 API（免注册、跨访客累计），
     按文章 id 计数；同一浏览器会话只计一次（sessionStorage 去重），
     再次打开只读取数值，不再 +1；
   · 接口不可用 / 超时 / 无 fetch 环境时整行保持隐藏，不影响阅读；
   日常更新不需要修改本文件，只需编辑 content.js
   ============================================================ */
(function () {
  "use strict";

  var DATA = window.SITE_CONTENT || { issues: [] };
  var TYPE_NAMES = { daily: "日刊", weekly: "周刊", monthly: "月刊", flash: "快讯" };
  var TYPE_SUBS = {
    daily: "每天十分钟，读懂光通信产业",
    weekly: "一周脉络，一次看完",
    monthly: "产业纵深，月度盘点"
  };

  /* ---------- 工具 ---------- */
  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function fmtDate(iso) {
    var p = String(iso || "").split("-");
    if (p.length !== 3) return iso || "";
    return p[0] + " 年 " + Number(p[1]) + " 月 " + Number(p[2]) + " 日";
  }

  function shortDate(iso) {
    var p = String(iso || "").split("-");
    if (p.length !== 3) return iso || "";
    return Number(p[1]) + "." + ("0" + Number(p[2])).slice(-2);
  }

  function issueUrl(issue) {
    return "#/issue/" + encodeURIComponent(issue.id);
  }

  function sortedIssues() {
    return DATA.issues.slice().sort(function (a, b) {
      return (b.date || "").localeCompare(a.date || "");
    });
  }

  function byType(type) {
    return sortedIssues().filter(function (i) { return i.type === type; });
  }

  function findIssue(id) {
    var m = DATA.issues.filter(function (i) { return i.id === id; });
    return m[0] || null;
  }

  /* ---------- 快讯（flash）：固定栏目位，不参与主刊权重竞争 ---------- */
  function mainIssues() {
    return sortedIssues().filter(function (i) { return i.type !== "flash"; });
  }

  function flashIssues() {
    return sortedIssues().filter(function (i) { return i.type === "flash"; });
  }

  function latestFlash() {
    return flashIssues()[0] || null;
  }

  function flashByDate(date) {
    var m = flashIssues().filter(function (i) { return i.date === date; });
    return m[0] || null;
  }

  /* ---------- 隐形水印：把作者编号编码为零宽字符 ---------- */
  function watermarkChars(str) {
    var bits = "";
    var s = String(str || "QODER");
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i) & 0xff;
      for (var b = 7; b >= 0; b--) bits += (c >> b) & 1 ? "1" : "0";
    }
    var out = "";
    for (var j = 0; j < bits.length; j++) {
      out += bits[j] === "1" ? "\u200C" : "\u200B";
    }
    return "\u200D" + out + "\u200D"; // U+200D 作为首尾定界符
  }

  var WM = watermarkChars(DATA.watermarkId);

  // 水印嵌入正文：首部与尾部各一次，肉眼不可见，可复制提取
  function wmText(text) {
    return WM + esc(text) + WM;
  }

  /* ---------- 阅读量（Abacus 公共计数 API，按文章 id 跨访客累计） ---------- */
  var VC_BASE = "https://abacus.jasoncameron.dev";
  var VC_NS = "guangtongxin-optical-news";
  var VC_TIMEOUT = 6000;

  // 详情页标题下的占位行：拿到数才显示，拿不到保持 hidden
  function readCountBlock(issue) {
    return '<div class="read-count" data-vc="' + esc(issue.id) + '" hidden>本文阅读量 <b>0</b></div>';
  }

  function vcFetch(url) {
    return new Promise(function (resolve, reject) {
      if (typeof fetch !== "function") { reject(new Error("no fetch")); return; }
      var timer = setTimeout(function () { reject(new Error("timeout")); }, VC_TIMEOUT);
      fetch(url)
        .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
        .then(function (j) { clearTimeout(timer); resolve(j && Number(j.value)); })
        .catch(function (e) { clearTimeout(timer); reject(e); });
    });
  }

  function loadReadCount(el) {
    var id = el.getAttribute("data-vc");
    if (!id) return;
    var counted = false;
    try {
      if (typeof sessionStorage !== "undefined" && !sessionStorage.getItem("vc-" + id)) {
        sessionStorage.setItem("vc-" + id, "1");
        counted = true;
      }
    } catch (e) { /* 无痕模式等存储不可用：退化为每次只读，不重复计数 */ }
    var url = VC_BASE + "/" + (counted ? "hit" : "get") + "/" + VC_NS + "/" + encodeURIComponent(id);
    vcFetch(url).then(function (n) {
      if (!isFinite(n) || n < 1) return;
      el.innerHTML = "本文阅读量 <b>" + n + "</b> · 按打开人数累计，同一会话只计一次";
      el.hidden = false;
    }).catch(function () { /* 统计服务不可用：保持隐藏，正文不受影响 */ });
  }

  function activateReadCounts() {
    var els;
    try {
      els = document.querySelectorAll("[data-vc]");
    } catch (e) { return; } /* 非浏览器环境（如校验沙箱）不认识该选择器 */
    if (!els || !els.length) return;
    for (var i = 0; i < els.length; i++) {
      try { loadReadCount(els[i]); } catch (e) { /* 沙箱元素缺接口：跳过 */ }
    }
  }

  /* ---------- 轻量 Markdown 渲染（正文用） ----------
     支持：## / ### 标题、- 与 1. 列表、| 表格、> 引用、**加粗**、--- 分割线 */
  function inlineMd(s) {
    return esc(s)
      .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g,
        '<a href="$2" target="_blank" rel="noopener">$1</a>')
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  }

  function splitRow(row) {
    return row.trim().replace(/^\|/, "").replace(/\|$/, "").split("|")
      .map(function (c) { return c.trim(); });
  }

  function isTableStart(lines, idx) {
    return /^\s*\|/.test(lines[idx] || "") &&
      /^\s*\|?[\s:|-]*-[\s:|-]*\|\s*$/.test(lines[idx + 1] || "");
  }

  function renderMarkdown(src) {
    var lines = String(src || "").replace(/\r\n/g, "\n").split("\n");
    var html = "";
    var i = 0;
    while (i < lines.length) {
      var line = lines[i];
      if (!line.trim()) { i++; continue; }

      if (isTableStart(lines, i)) {
        var head = splitRow(line);
        i += 2;
        var rows = [];
        while (i < lines.length && /^\s*\|/.test(lines[i])) { rows.push(splitRow(lines[i])); i++; }
        html += '<table class="md-table"><thead><tr>' +
          head.map(function (c) { return "<th>" + inlineMd(c) + "</th>"; }).join("") +
          "</tr></thead><tbody>" +
          rows.map(function (r) {
            return "<tr>" + r.map(function (c) { return "<td>" + inlineMd(c) + "</td>"; }).join("") + "</tr>";
          }).join("") +
          "</tbody></table>";
        continue;
      }
      if (/^###\s+/.test(line)) { html += "<h4>" + inlineMd(line.replace(/^###\s+/, "")) + "</h4>"; i++; continue; }
      if (/^##\s+/.test(line)) { html += "<h3>" + inlineMd(line.replace(/^##\s+/, "")) + "</h3>"; i++; continue; }
      if (/^#\s+/.test(line)) { html += "<h3>" + inlineMd(line.replace(/^#\s+/, "")) + "</h3>"; i++; continue; }
      if (/^-{3,}\s*$/.test(line)) { html += "<hr>"; i++; continue; }
      if (/^>\s?/.test(line)) {
        var bq = [];
        while (i < lines.length && /^>\s?/.test(lines[i])) { bq.push(lines[i].replace(/^>\s?/, "")); i++; }
        html += "<blockquote>" + bq.map(inlineMd).join("<br>") + "</blockquote>";
        continue;
      }
      if (/^\s*[-*]\s+/.test(line)) {
        var ul = [];
        while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) { ul.push(lines[i].replace(/^\s*[-*]\s+/, "")); i++; }
        html += "<ul>" + ul.map(function (t) { return "<li>" + inlineMd(t) + "</li>"; }).join("") + "</ul>";
        continue;
      }
      if (/^\s*\d+[.、]\s*/.test(line)) {
        var ol = [];
        while (i < lines.length && /^\s*\d+[.、]\s*/.test(lines[i])) { ol.push(lines[i].replace(/^\s*\d+[.、]\s*/, "")); i++; }
        html += "<ol>" + ol.map(function (t) { return "<li>" + inlineMd(t) + "</li>"; }).join("") + "</ol>";
        continue;
      }
      var para = [];
      while (i < lines.length && lines[i].trim() &&
        !/^(#{1,3}\s|>\s?|\s*[-*]\s|\s*\d+[.、]\s|\|)/.test(lines[i]) &&
        !/^-{3,}\s*$/.test(lines[i])) { para.push(lines[i]); i++; }
      html += "<p>" + para.map(inlineMd).join("<br>") + "</p>";
    }
    return html;
  }

  // 首页摘要：剥掉 Markdown 标记，取第一段较长的正文做导读
  function plainExcerpt(src, max) {
    var lines = String(src || "").replace(/\r\n/g, "\n").split("\n");
    var limit = max || 160;
    for (var i = 0; i < lines.length; i++) {
      if (/^(>|\||-{3,})/.test(lines[i].trim())) continue;
      var t = lines[i].replace(/^#+\s*/, "").replace(/^\s*[-*]\s+/, "")
        .replace(/\*\*/g, "").trim();
      if (t.length >= 20) return t.length > limit ? t.slice(0, limit) + "……" : t;
    }
    return "";
  }

  /* ---------- 渲染片段 ---------- */
  function metaLine(issue) {
    return '<div class="issue-meta">' +
      esc(issue.issueNo || TYPE_NAMES[issue.type] || "") +
      '<span class="sep">·</span>' + fmtDate(issue.date) +
      "</div>";
  }

  function kicker(type, extra) {
    return '<span class="kicker"><span class="dot"></span>' +
      esc(TYPE_NAMES[type] || "") + (extra ? " · " + esc(extra) : "") + "</span>";
  }

  function thumb(issue, cls) {
    if (issue.image) {
      return '<div class="' + cls + '"><img src="' + esc(issue.image) + '" alt="' + esc(issue.title) + '" loading="lazy"></div>';
    }
    return '<div class="' + cls + ' ' + cls + '--empty">' + esc(TYPE_NAMES[issue.type] || "刊") + "</div>";
  }

  function figureBlock(issue) {
    if (issue.image) {
      return '<figure class="issue-figure">' +
        '<img src="' + esc(issue.image) + '" alt="' + esc(issue.title) + '">' +
        "<figcaption>配图 · " + esc(issue.issueNo || "") + "</figcaption>" +
        "</figure>";
    }
    return '<figure class="issue-figure">' +
      '<div class="figure-placeholder">' + esc(TYPE_NAMES[issue.type] || "刊") + "</div>" +
      "<figcaption>本期暂无配图</figcaption>" +
      "</figure>";
  }

  // 头版大卡：图上文下，杂志 hero 位
  function leadBlock(issue) {
    var link = issue.link
      ? '<a class="read-more" href="' + esc(issue.link) + '" target="_blank" rel="noopener">' +
        esc(issue.linkText || "查看原文") + " ↗</a>"
      : "";
    return '<article class="hero-card">' +
      '<a class="hero-figure" href="' + issueUrl(issue) + '">' +
      (issue.image
        ? '<img src="' + esc(issue.image) + '" alt="' + esc(issue.title) + '">'
        : '<span class="figure-placeholder">' + esc(TYPE_NAMES[issue.type] || "刊") + "</span>") +
      '<span class="hero-badge">' + esc(TYPE_NAMES[issue.type] || "") + "</span>" +
      "</a>" +
      '<div class="hero-text">' +
      kicker(issue.type, "最新一期") +
      '<h2 class="issue-title"><a href="' + issueUrl(issue) + '">' + esc(issue.title) + "</a></h2>" +
      metaLine(issue) +
      '<p class="issue-summary">' + esc(issue.summary || "") + "</p>" +
      '<p class="issue-body">' + wmText(plainExcerpt(issue.body) || plainExcerpt(issue.summary)) + "</p>" +
      '<div class="hero-actions"><a class="read-more" href="' + issueUrl(issue) + '">阅读全文 →</a>' + link + "</div>" +
      "</div></article>";
  }

  // 右侧 rail：编号热榜
  function rankBlock(list) {
    return '<ol class="rank">' + list.map(function (issue, k) {
      return '<li><a href="' + issueUrl(issue) + '">' +
        '<span class="rk">' + (k + 1) + "</span>" +
        '<div class="rank-body"><h4>' + esc(issue.title) + "</h4>" +
        '<p class="rank-meta">' + esc(TYPE_NAMES[issue.type] || "") +
        " · " + esc(issue.issueNo || "") + " · " + shortDate(issue.date) + "</p></div>" +
        "</a></li>";
    }).join("") + "</ol>";
  }

  // 栏目速览卡（带配图）
  function sideCard(issue) {
    if (!issue) return "";
    return '<a class="side-card" href="' + issueUrl(issue) + '">' +
      thumb(issue, "side-thumb") +
      '<div class="side-text">' +
      '<span class="type">' + esc(TYPE_NAMES[issue.type] || "") + "</span>" +
      "<h3>" + esc(issue.title) + "</h3>" +
      "<p>" + esc(plainExcerpt(issue.summary, 64) || "") + "</p>" +
      '<span class="date">' + esc(issue.issueNo || "") + " · " + fmtDate(issue.date) + "</span>" +
      "</div></a>";
  }

  // 信息流条目：左缩略图 + 右文（opts.skipDate：日期章下收起重复日期）
  function listItem(issue, opts) {
    var o = opts || {};
    return '<a class="list-item" href="' + issueUrl(issue) + '">' +
      thumb(issue, "feed-thumb") +
      '<div class="feed-main">' +
      '<div class="feed-meta"><span class="tag">' + esc(TYPE_NAMES[issue.type] || "") + "</span>" +
      esc(issue.issueNo || "") +
      (o.skipDate ? "" : '<span class="sep">·</span>' + fmtDate(issue.date)) + "</div>" +
      "<h3>" + esc(issue.title) + "</h3>" +
      "<p>" + esc(plainExcerpt(issue.summary, 110) || "") + "</p>" +
      '<span class="more">全文 →</span></div>' +
      "</a>";
  }

  // 按日期分桶的信息流：同一天多篇收进同一个日期章（The Verge date stamp 式）
  function feedGroups(list) {
    var html = "";
    var i = 0;
    while (i < list.length) {
      var d = list[i].date;
      var group = [];
      while (i < list.length && list[i].date === d) { group.push(list[i]); i++; }
      if (group.length > 1) {
        html += '<div class="feed-day">' + fmtDate(d) +
          "<small>当日 " + group.length + " 篇</small></div>";
        html += group.map(function (it) { return listItem(it, { skipDate: true }); }).join("");
      } else {
        html += listItem(group[0]);
      }
    }
    return html;
  }

  // 首页快讯条：Hero 下方的固定栏目位（36氪快讯带 / Verge Quick Posts 式）
  function flashBar(flash) {
    if (!flash) return "";
    var links = flash.links || [];
    if (!links.length) return "";
    var shown = links.slice(0, 4);
    return '<section class="flash-bar">' +
      '<div class="flash-head"><b>今日快讯</b><span>/ Today in Optics · ' +
      shortDate(flash.date) + "</span></div>" +
      '<ul class="flash-list">' + shown.map(function (l, k) {
        return "<li><a href=\"" + esc(l.u) + '" target="_blank" rel="noopener">' +
          '<span class="fl-no">' + (k + 1) + "</span>" +
          '<span class="fl-title">' + esc(l.t) + "</span>" +
          '<span class="fl-src">' + esc(l.src) + "</span>" +
          '<span class="fl-ext">↗</span></a></li>';
      }).join("") + "</ul>" +
      '<a class="flash-all" href="' + issueUrl(flash) + '">全部 ' + links.length +
      " 条，含编辑点评 →</a>" +
      "</section>";
  }

  function label(title, sub) {
    return '<div class="section-label"><b>' + esc(title) + "</b>" +
      (sub ? "<span>/ " + esc(sub) + "</span>" : "") + "</div>";
  }

  /* ---------- 页面 ---------- */
  function pageHome() {
    var all = mainIssues();
    if (!all.length) return '<div class="empty">暂无内容，请先编辑 content.js 添加一期新闻。</div>';
    var latest = all[0];
    var rankList = all.slice(1, 7);
    var feed = all.slice(1, 6);

    return '<div class="home-grid">' +
      '<div class="home-main">' +
      leadBlock(latest) +
      flashBar(latestFlash()) +
      label("栏目速览", "日更 · 周汇 · 月深") +
      '<div class="cluster-grid">' +
      ["daily", "weekly", "monthly"].map(function (t) { return sideCard(byType(t)[0]); }).join("") +
      "</div>" +
      label("近期更新", "按发布时间排序") +
      '<div class="issue-list">' + feedGroups(feed) + "</div>" +
      '<p class="archive-cta"><a href="#/archive">浏览全部历史期数（按日期归档）→</a></p>' +
      "</div>" +
      '<aside class="home-side">' +
      '<div class="rail-box"><h3 class="rail-title">最新上线<small>Latest</small></h3>' +
      rankBlock(rankList) + "</div>" +
      '<div class="rail-box rail-about"><h3 class="rail-title">关于本站<small>About</small></h3>' +
      "<p>光通信产业新闻日刊，AI 生成整理，覆盖 CPO、硅光、光模块、光纤光缆与上下游资本动态。内容仅供行业资讯整理，不构成投资建议。</p>" +
      '<a class="rail-link" href="#/daily">从今天的日刊读起 →</a></div>' +
      "</aside>" +
      "</div>";
  }

  function pageType(type) {
    var list = byType(type);
    if (!list.length) return label(TYPE_NAMES[type]) + '<div class="empty">该栏目还没有内容，在 content.js 中新增一条 type 为 "' + type + '" 的记录即可。</div>';
    var rest = list.slice(1);
    return label(TYPE_NAMES[type], TYPE_SUBS[type]) +
      '<div class="lead-wrap">' + leadBlock(list[0]) + "</div>" +
      (type === "daily" ? flashBar(flashByDate(list[0].date)) : "") +
      (rest.length
        ? label("往期回顾", "共 " + list.length + " 期") + '<div class="issue-list">' + feedGroups(rest) + "</div>"
        : "");
  }

  function pageArchive() {
    var all = sortedIssues();
    var byYear = {};
    all.forEach(function (i) {
      var y = (i.date || "未知").slice(0, 4);
      (byYear[y] = byYear[y] || []).push(i);
    });
    var html = label("按日期归档", "共 " + all.length + " 期");
    Object.keys(byYear).sort().reverse().forEach(function (year) {
      html += '<section class="archive-group"><h2>' + esc(year) + ' 年</h2><table class="archive-table"><tbody>';
      byYear[year].forEach(function (i) {
        html += "<tr><td>" + fmtDate(i.date) + "</td><td>" + esc(TYPE_NAMES[i.type] || "") + "</td>" +
          "<td><a href=\"" + issueUrl(i) + "\">" + esc(i.issueNo || "") + "｜" + esc(i.title) + "</a></td></tr>";
      });
      html += "</tbody></table></section>";
    });
    return html || '<div class="empty">暂无内容。</div>';
  }

  // 详情页：上一期 / 下一期（只走主刊序列，快讯不插队）
  function prevNextBlock(issue) {
    var all = mainIssues();
    var idx = -1;
    all.forEach(function (it, k) { if (it.id === issue.id) idx = k; });
    var newer = idx > 0 ? all[idx - 1] : null;   // 更新的一期
    var older = idx >= 0 && idx < all.length - 1 ? all[idx + 1] : null;
    if (!newer && !older) return "";
    function card(dir, it) {
      if (!it) return '<div class="pn-card pn-card--ghost"></div>';
      return '<a class="pn-card" href="' + issueUrl(it) + '">' +
        '<span class="pn-dir">' + dir + "</span>" +
        '<span class="pn-title">' + esc(it.title) + "</span>" +
        '<span class="pn-meta">' + esc(TYPE_NAMES[it.type] || "") + " · " + fmtDate(it.date) + "</span></a>";
    }
    return '<nav class="pn-grid">' + card("← 更新", newer) + card("更早 →", older) + "</nav>";
  }

  // 快讯详情页：链接目录模板（非长文排版），水印照常嵌入，出口指回当日主刊
  function flashPage(issue) {
    var links = issue.links || [];
    var sameDay = mainIssues().filter(function (i) { return i.date === issue.date; });
    var back = sameDay[0];
    return '<a class="backlink" href="#/archive">← 全部归档</a>' +
      '<article class="flash-issue">' +
      '<header class="article-head">' +
      kicker("flash", "每日链接盘点") +
      '<h2 class="issue-title">' + esc(issue.title) + "</h2>" +
      '<div class="issue-meta">' + fmtDate(issue.date) + "</div>" +
      readCountBlock(issue) +
      (issue.summary ? '<p class="issue-summary">' + esc(issue.summary) + "</p>" : "") +
      "</header>" +
      '<ol class="flash-full">' + WM + links.map(function (l) {
        return "<li>" +
          '<a class="ff-title" href="' + esc(l.u) + '" target="_blank" rel="noopener">' +
          esc(l.t) + ' <span class="fl-ext">↗</span></a>' +
          '<div class="ff-src">' + esc(l.src) + "</div>" +
          (l.note ? '<p class="ff-note">' + esc(l.note) + "</p>" : "") +
          "</li>";
      }).join("") + WM + "</ol>" +
      '<div class="article-actions"><span class="author">' + esc(DATA.author || "") + "</span>" +
      " · 链接均指向原网站，阅读权限内容请遵守来源站点规则（本页含隐形数字水印）</div>" +
      (back
        ? '<p class="flash-back"><a href="' + issueUrl(back) + '">← 回到今日主刊｜' +
          esc(back.title) + "</a></p>"
        : "") +
      "</article>";
  }

  function pageIssue(id) {
    var issue = findIssue(id);
    if (!issue) return '<div class="empty">未找到该期内容。<a href="#/" style="color:var(--site-accent)">返回首页</a></div>';
    if (issue.type === "flash") return flashPage(issue);
    var link = issue.link
      ? '<p class="origin-link">原文链接：<a href="' + esc(issue.link) + '" target="_blank" rel="noopener">' + esc(issue.linkText || issue.link) + "</a></p>"
      : "";
    var sameFlash = flashByDate(issue.date);
    var flashJump = sameFlash
      ? '<p class="flash-jump"><a href="' + issueUrl(sameFlash) + '">同期快讯 · ' +
        esc(sameFlash.date) .replace(/-/g, ".") + " 共 " + (sameFlash.links || []).length +
        ' 条链接，速览 →</a></p>'
      : "";
    return '<a class="backlink" href="#/' + esc(issue.type) + '">← 返回' + esc(TYPE_NAMES[issue.type] || "首页") + "</a>" +
      '<article class="article">' +
      '<header class="article-head">' +
      kicker(issue.type) +
      '<h2 class="issue-title">' + esc(issue.title) + "</h2>" +
      metaLine(issue) +
      readCountBlock(issue) +
      (issue.summary ? '<p class="issue-summary">' + esc(issue.summary) + "</p>" : "") +
      flashJump +
      "</header>" +
      figureBlock(issue) +
      '<div class="issue-body md">' + WM + renderMarkdown(issue.body || "") + WM + "</div>" +
      '<div class="article-actions"><span class="author">' + esc(DATA.author || "") + "</span>" +
      " · 转载请附上本文链接并注明出处（正文含隐形数字水印）" + link +
      "</div></article>" +
      prevNextBlock(issue);
  }

  /* ---------- 路由 ---------- */
  var app = document.getElementById("app");

  function route() {
    var hash = location.hash || "#/";
    var m;
    if (hash === "#/" || hash === "#" || hash === "") render(pageHome(), "home");
    else if (hash === "#/daily") render(pageType("daily"), "daily");
    else if (hash === "#/weekly") render(pageType("weekly"), "weekly");
    else if (hash === "#/monthly") render(pageType("monthly"), "monthly");
    else if (hash === "#/archive") render(pageArchive(), "archive");
    else if ((m = hash.match(/^#\/issue\/(.+)$/))) render(pageIssue(decodeURIComponent(m[1])), "");
    else render(pageHome(), "home");

    window.scrollTo(0, 0);
  }

  function render(html, activeTab) {
    app.innerHTML = html;
    var links = document.querySelectorAll("#main-nav a");
    for (var i = 0; i < links.length; i++) {
      links[i].classList.toggle("active", links[i].getAttribute("data-tab") === activeTab);
    }
    activateReadCounts();
  }

  /* ---------- 初始化 ---------- */
  if (DATA.siteName) {
    document.title = DATA.siteName;
    var nameEl = document.getElementById("site-name");
    if (nameEl) nameEl.textContent = DATA.siteName;
  }
  if (DATA.tagline) {
    var tg = document.getElementById("site-tagline");
    if (tg) tg.textContent = DATA.tagline;
  }
  if (DATA.author) {
    var au = document.getElementById("footer-author");
    if (au) au.textContent = DATA.author;
  }
  var countEl = document.getElementById("issue-count");
  if (countEl) {
    var nFlash = flashIssues().length;
    countEl.textContent = "已更新 " + mainIssues().length + " 期" +
      (nFlash ? " · 快讯 " + nFlash + " 天" : "");
  }
  var today = document.getElementById("today-label");
  if (today) {
    var d = new Date();
    var week = ["日", "一", "二", "三", "四", "五", "六"][d.getDay()];
    today.textContent = fmtDate(d.getFullYear() + "-" + (d.getMonth() + 1) + "-" + d.getDate()) + " 星期" + week;
  }

  window.addEventListener("hashchange", route);
  route();
})();
