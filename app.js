/* ============================================================
   应用逻辑：渲染 / 路由 / 归档 / 隐形水印
   日常更新不需要修改本文件，只需编辑 content.js
   ============================================================ */
(function () {
  "use strict";

  var DATA = window.SITE_CONTENT || { issues: [] };
  var TYPE_NAMES = { daily: "日刊", weekly: "周刊", monthly: "月刊" };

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

  function leadBlock(issue) {
    var link = issue.link
      ? '<a class="read-more" href="' + esc(issue.link) + '" target="_blank" rel="noopener">' +
        esc(issue.linkText || "查看原文") + " →</a>"
      : "";
    return '<article class="lead">' +
      '<div class="lead-main">' +
      '<span class="kicker"><span class="dot"></span>' + esc(TYPE_NAMES[issue.type] || "") + " · 最新一期</span>" +
      '<h2 class="issue-title"><a href="#/issue/' + encodeURIComponent(issue.id) + '">' + esc(issue.title) + "</a></h2>" +
      metaLine(issue) +
      '<p class="issue-summary">' + esc(issue.summary || "") + "</p>" +
      '<p class="issue-body">' + wmText(plainExcerpt(issue.body) || plainExcerpt(issue.summary)) + "</p>" +
      '<a class="read-more" href="#/issue/' + encodeURIComponent(issue.id) + '">阅读全文 →</a>' + link +
      "</div>" +
      figureBlock(issue) +
      "</article>";
  }

  function listItem(issue) {
    return '<a class="list-item" href="#/issue/' + encodeURIComponent(issue.id) + '">' +
      '<div class="no">' + fmtDate(issue.date) + "<strong>" + esc(TYPE_NAMES[issue.type] || "") + "</strong></div>" +
      "<div><h3>" + esc(issue.title) + "</h3>" +
      "<p>" + esc(issue.summary || "") + "</p>" +
      '<span class="more">全文 →</span></div>' +
      "</a>";
  }

  function sideCard(issue) {
    if (!issue) return "";
    return '<a class="side-card" href="#/issue/' + encodeURIComponent(issue.id) + '">' +
      '<span class="type">' + esc(TYPE_NAMES[issue.type] || "") + "</span>" +
      "<h3>" + esc(issue.title) + "</h3>" +
      '<span class="date">' + esc(issue.issueNo || "") + " · " + fmtDate(issue.date) + "</span>" +
      "</a>";
  }

  function label(text) {
    return '<div class="section-label">' + esc(text) + "</div>";
  }

  /* ---------- 页面 ---------- */
  function pageHome() {
    var all = sortedIssues();
    if (!all.length) return '<div class="empty">暂无内容，请先编辑 content.js 添加一期新闻。</div>';
    var latest = all[0];
    var others = all.slice(1, 4);

    return label("最新一期 · 置顶") +
      leadBlock(latest) +
      label("各栏目最新") +
      '<div class="lead" style="grid-template-columns:1fr 1fr;gap:var(--gap-m);margin-bottom:var(--gap-l)">' +
      ["daily", "weekly", "monthly"].map(function (t) { return sideCard(byType(t)[0]); }).join("") +
      "</div>" +
      label("近期更新") +
      '<div class="issue-list">' + others.map(listItem).join("") + "</div>" +
      '<p style="margin-top:var(--gap-l);text-align:center;font-family:var(--sans);font-size:13px">' +
      '<a href="#/archive" style="color:var(--site-accent)">浏览全部历史期数（按日期归档）→</a></p>';
  }

  function pageType(type) {
    var list = byType(type);
    if (!list.length) return label(TYPE_NAMES[type]) + '<div class="empty">该栏目还没有内容，在 content.js 中新增一条 type 为 "' + type + '" 的记录即可。</div>';
    var rest = list.slice(1);
    return label(TYPE_NAMES[type]) +
      leadBlock(list[0]) +
      (rest.length
        ? label("往期回顾") + '<div class="issue-list">' + rest.map(listItem).join("") + "</div>"
        : "");
  }

  function pageArchive() {
    var all = sortedIssues();
    var byYear = {};
    all.forEach(function (i) {
      var y = (i.date || "未知").slice(0, 4);
      (byYear[y] = byYear[y] || []).push(i);
    });
    var html = label("按日期归档 · 共 " + all.length + " 期");
    Object.keys(byYear).sort().reverse().forEach(function (year) {
      html += '<section class="archive-group"><h2>' + esc(year) + ' 年</h2><table class="archive-table"><tbody>';
      byYear[year].forEach(function (i) {
        html += "<tr><td>" + fmtDate(i.date) + "</td><td>" + esc(TYPE_NAMES[i.type] || "") + "</td>" +
          "<td><a href=\"#/issue/" + encodeURIComponent(i.id) + "\">" + esc(i.issueNo || "") + "｜" + esc(i.title) + "</a></td></tr>";
      });
      html += "</tbody></table></section>";
    });
    return html || '<div class="empty">暂无内容。</div>';
  }

  function pageIssue(id) {
    var issue = findIssue(id);
    if (!issue) return '<div class="empty">未找到该期内容。<a href="#/" style="color:var(--site-accent)">返回首页</a></div>';
    var link = issue.link
      ? '<p style="margin-top:var(--gap-s)">原文链接：<a href="' + esc(issue.link) + '" target="_blank" rel="noopener">' + esc(issue.linkText || issue.link) + "</a></p>"
      : "";
    return '<a class="backlink" href="#/' + esc(issue.type) + '">← 返回' + esc(TYPE_NAMES[issue.type] || "首页") + "</a>" +
      '<article class="article">' +
      '<span class="kicker"><span class="dot"></span>' + esc(TYPE_NAMES[issue.type] || "") + "</span>" +
      '<h2 class="issue-title">' + esc(issue.title) + "</h2>" +
      metaLine(issue) +
      (issue.summary ? '<p class="issue-summary">' + esc(issue.summary) + "</p>" : "") +
      figureBlock(issue) +
      '<div class="issue-body md">' + WM + renderMarkdown(issue.body || "") + WM + "</div>" +
      '<div class="article-actions">' + esc(DATA.author || "") +
      " · 转载请附上本文链接并注明出处（正文含隐形数字水印）" + link +
      "</div></article>";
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
  var today = document.getElementById("today-label");
  if (today) {
    var d = new Date();
    var week = ["日", "一", "二", "三", "四", "五", "六"][d.getDay()];
    today.textContent = fmtDate(d.getFullYear() + "-" + (d.getMonth() + 1) + "-" + d.getDate()) + " 星期" + week;
  }

  window.addEventListener("hashchange", route);
  route();
})();
