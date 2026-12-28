/* Mastering Epistemology — the AI study companion.

   A small floating box on chapter and concept pages that knows the page you
   are reading. Signed-in readers can use their own Claude (Anthropic) or ChatGPT
   (OpenAI) API key, or any OpenAI-compatible service; the browser talks to the
   provider directly and the key is kept in the reader's own Google Drive
   (see account.js). Everyone else gets the free assistant configured in
   assets/ai-config.js, or, if none is configured, a ready-made prompt to
   paste into the free ChatGPT or Claude website. */
(function () {
  "use strict";
  var SCRIPT = document.currentScript && document.currentScript.src;
  var ROOT = SCRIPT ? new URL("../", SCRIPT).href : new URL("./", location.href).href;
  var CONFIG = window.EPIS_AI_CONFIG || {};
  var FA = document.documentElement.lang === "fa";
  var HOME = ROOT + (FA ? "fa/" : "");
  function T(en, fa) { return FA ? fa : en; }
  function N(x) { return FA ? String(x).replace(/\d/g, function (d) { return "۰۱۲۳۴۵۶۷۸۹"[d]; }) : String(x); }

  var MODELS = {
    anthropic: [
      { id: "claude-opus-5", name: "Claude Opus 5", note: T("best answers · roughly $0.17 for the first question in a chapter, about 4¢ for each follow-up", "بهترین پاسخ‌ها · حدودِ ۱۷ سنت برای نخستین پرسش در هر فصل و حدودِ ۴ سنت برای هر پرسشِ بعدی") },
      { id: "claude-sonnet-5", name: "Claude Sonnet 5", note: T("fast and strong · roughly 7¢ for the first question in a chapter, 1–2¢ after", "سریع و قوی · حدودِ ۷ سنت برای نخستین پرسش در هر فصل و ۱ تا ۲ سنت پس از آن") },
      { id: "claude-haiku-4-5", name: "Claude Haiku 4.5", note: T("quickest and cheapest · roughly 3–4¢ for the first question in a chapter, under 1¢ after", "سریع‌ترین و ارزان‌ترین · حدودِ ۳ تا ۴ سنت برای نخستین پرسش در هر فصل و کمتر از ۱ سنت پس از آن") }
    ],
    openai: ["gpt-5", "gpt-5-mini", "gpt-4.1", "gpt-4.1-mini", "gpt-4o-mini"]
  };
  var MODES = {
    explain: { label: T("Explain", "توضیح"), hint: T("Ask anything about this page", "هر پرسشی دربارهٔ این صفحه بپرسید"), ask: T("Ask about this page…", "دربارهٔ این صفحه بپرسید…") },
    socratic: { label: T("Socratic tutor", "معلمِ سقراطی"), hint: T("It answers with questions that lead you there", "با پرسش شما را به پاسخ می‌رساند"), ask: T("What do you want to understand?", "چه چیزی را می‌خواهید بفهمید؟") },
    debate: { label: T("Debate me", "با من مناظره کن"), hint: T("State a view; it argues the other side", "دیدگاهی بگویید؛ از طرفِ مقابل دفاع می‌کند"), ask: T("State your view…", "دیدگاهتان را بگویید…") },
    quiz: { label: T("Quiz me", "از من بپرس"), hint: T("It asks, you answer, it grades", "می‌پرسد، پاسخ می‌دهید، ارزیابی می‌کند"), ask: T("Send to start the quiz", "برای شروعِ آزمون بفرستید") }
  };
  var MODE_RULES = {
    explain: "",
    socratic: "Teach Socratically. Do not give the answer outright. Ask one short question at a time that leads the reader toward it, respond to their answer, confirm what is right and gently correct what is not. Only summarise the answer once they have reached it or ask you to.",
    debate: "Act as a debate partner. Take the opposing side of whatever position the reader states and argue it as strongly and fairly as you can (steelman it). Keep each turn short. After a few exchanges, name the crux of the disagreement and what evidence would settle it.",
    quiz: "Quiz the reader on this page. Ask one question at a time, mixing recall, application to a new case, and 'what would change if…' questions. Wait for the answer, grade it briefly and explain, then ask the next. Keep a running score."
  };

  function get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* ignore */ } }
  function json(k, fb) { try { return JSON.parse(get(k) || "null") || fb; } catch (e) { return fb; } }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function signedIn() { return !!(window.EpisAccount && window.EpisAccount.signedIn()); }

  /* ------------------------------------------------------------ settings */
  function settings() {
    var s = json("epis-ai", {});
    s.keys = s.keys || {}; s.models = s.models || {};
    s.provider = s.provider || "anthropic";
    return s;
  }
  function saveSettings(s) { s.updated = Date.now(); set("epis-ai", JSON.stringify(s)); document.dispatchEvent(new Event("epis:ai")); }
  // Which service answers right now: the reader's own key when signed in, otherwise the free option.
  function engine() {
    var s = settings();
    if (signedIn() && s.keys[s.provider]) {
      if (s.provider === "anthropic") {
        var m = s.models.anthropic || "claude-opus-5";
        var info = MODELS.anthropic.filter(function (x) { return x.id === m; })[0];
        return { kind: "anthropic", key: s.keys.anthropic, model: m, label: (info ? info.name : m) + T(" · your key", " · کلیدِ شما"), full: true };
      }
      if (s.provider === "openai") return { kind: "openai", base: "https://api.openai.com/v1", key: s.keys.openai, model: s.models.openai || "gpt-5-mini", label: (s.models.openai || "gpt-5-mini") + T(" · your key", " · کلیدِ شما"), full: true };
      return { kind: "openai", base: (s.base || "").replace(/\/+$/, ""), key: s.keys.compat, model: s.models.compat || "", label: (s.models.compat || "model") + " · " + (s.base || "").replace(/^https?:\/\//, "").split("/")[0], full: true };
    }
    if (CONFIG.freeBase) return { kind: "openai", base: CONFIG.freeBase.replace(/\/+$/, ""), key: CONFIG.freeKey || "", model: CONFIG.freeModel || "", label: CONFIG.freeName || T("Free assistant", "دستیارِ رایگان"), full: false };
    return { kind: "handoff", label: T("Free: continue in ChatGPT or Claude", "رایگان: ادامه در ChatGPT یا Claude"), full: false };
  }

  /* ------------------------------------------------------------ the page as context */
  var article = document.querySelector("article[data-slug]");
  var concept = document.querySelector(".cpage .entry");
  var pageKey = decodeURIComponent(location.href.split(/[?#]/)[0].slice(ROOT.length)).replace(/\.html$/, "").replace(/(^|\/)index$/, "$1");
  function pageTitle() {
    var t = document.querySelector(".focus-head .ftitle") || document.querySelector(".hero h1:not(.l-fa)") || document.querySelector("h1");
    return t ? t.textContent.trim() : document.title;
  }
  function blockText(el) {
    var c = el.cloneNode(true);
    c.querySelectorAll("button, .selfcheck, .hl-ui, figure.diagram svg, script, style").forEach(function (x) { x.remove(); });
    return c.textContent.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  }
  function fullText() {
    if (article) {
      var out = [];
      article.querySelectorAll(".prose > *").forEach(function (el) {
        if (el.tagName === "H2") out.push("\n## " + (el.querySelector(".ht") || el).textContent.trim());
        else if (el.tagName === "H3") out.push("\n### " + el.textContent.trim());
        else { var t = blockText(el); if (t) out.push(t); }
      });
      return out.join("\n\n");
    }
    if (concept) return blockText(concept.querySelector(FA ? ".l-fa" : ".l-en") || concept);
    return "";
  }
  function currentSection() {
    if (!article) return { title: "", text: fullText().slice(0, 6000) };
    var heads = article.querySelectorAll(".prose h2[id]"), cur = null;
    for (var i = 0; i < heads.length; i++) if (heads[i].getBoundingClientRect().top < window.innerHeight * 0.4) cur = heads[i];
    var parts = [], el = cur ? cur.nextElementSibling : article.querySelector(".prose").firstElementChild;
    while (el && el.tagName !== "H2") { parts.push(blockText(el)); el = el.nextElementSibling; }
    return { title: cur ? (cur.querySelector(".ht") || cur).textContent.trim() : T("Introduction", "مقدمه"), text: parts.join("\n\n").slice(0, 7000) };
  }
  function systemPrompt(mode) {
    return ["You are a patient, rigorous study companion for \"Mastering Epistemology\", a free guide to epistemology and critical thinking.",
      "The reader is on the page given below. Ground your answers in it and say so when you go beyond it.",
      "Be concise: short paragraphs, plain words, and a concrete example when it helps. Use Markdown lightly (bold, short lists).",
      "When you draw on a section of the page, name it in double square brackets, exactly as titled, like [[The Gettier problem]].",
      FA ? "The reader is using the Persian edition, and the page below is in Persian. Reply in Persian (fluent, natural Persian, with English terms in parentheses only where they help), unless the reader writes in another language."
        : "Reply in the language the reader writes in; if they write in Persian, answer in Persian.",
      settings().depth === "deep"
        ? "Think carefully before answering: test the claim against objections and counter-examples, separate what the text says from your own view, and say how confident you are. Stay focused; length is fine when it earns its place."
        : "Keep answers short, about 150 words or fewer, unless the reader asks for more.",
      MODE_RULES[mode] || ""].join(" ").trim();
  }

  /* ------------------------------------------------------------ chats kept per page */
  function chats() { return json("epis-chats", {}); }
  var live = null; // the conversation while an answer is streaming in
  function chat() { return live || chats()[pageKey] || { mode: "explain", messages: [] }; }
  function saveChat(c) {
    var all = chats();
    c.updated = Date.now();
    c.title = pageTitle();
    c.messages = c.messages.slice(-40);
    all[pageKey] = c;
    set("epis-chats", JSON.stringify(all));
    document.dispatchEvent(new Event("epis:chats"));
  }

  /* ------------------------------------------------------------ markdown, safely */
  var headIds = {};
  if (article) article.querySelectorAll(".prose h2[id]").forEach(function (h) { headIds[(h.querySelector(".ht") || h).textContent.trim().toLowerCase()] = h.id; });
  function inline(s) {
    return s.replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>")
      .replace(/\[\[([^\]]+)\]\]/g, function (m, t) {
        var id = headIds[t.trim().toLowerCase()];
        return id ? '<a class="cite" href="#' + id + '">' + t + "</a>" : t;
      })
      .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  }
  function md(text) {
    var lines = esc(text).split("\n"), out = [], list = null, code = null, para = [];
    function flush() { if (para.length) { out.push('<p dir="auto">' + inline(para.join("<br>")) + "</p>"); para = []; } }
    function endList() { if (list) { out.push("</" + list + ">"); list = null; } }
    lines.forEach(function (l) {
      if (code !== null) { if (/^```/.test(l)) { out.push("<pre><code>" + code.join("\n") + "</code></pre>"); code = null; } else code.push(l); return; }
      if (/^```/.test(l)) { flush(); endList(); code = []; return; }
      var h = l.match(/^(#{1,4})\s+(.*)/), ul = l.match(/^\s*[-*•]\s+(.*)/), ol = l.match(/^\s*\d+[.)]\s+(.*)/);
      if (h) { flush(); endList(); out.push('<h4 dir="auto">' + inline(h[2]) + "</h4>"); }
      else if (ul || ol) {
        flush();
        var kind = ul ? "ul" : "ol";
        if (list !== kind) { endList(); out.push("<" + kind + ' dir="auto">'); list = kind; }
        out.push("<li>" + inline((ul || ol)[1]) + "</li>");
      } else if (/^&gt;\s?/.test(l)) { flush(); endList(); out.push('<blockquote dir="auto">' + inline(l.replace(/^&gt;\s?/, "")) + "</blockquote>"); }
      else if (!l.trim()) { flush(); endList(); }
      else { endList(); para.push(l); }
    });
    if (code !== null) out.push("<pre><code>" + code.join("\n") + "</code></pre>");
    flush(); endList();
    return out.join("");
  }

  /* ------------------------------------------------------------ talking to the providers */
  function readSSE(res, onData) {
    var reader = res.body.getReader(), dec = new TextDecoder(), buf = "";
    function pump() {
      return reader.read().then(function (r) {
        if (r.done) return;
        buf += dec.decode(r.value, { stream: true });
        var parts = buf.split(/\r?\n\r?\n/);
        buf = parts.pop();
        parts.forEach(function (block) {
          var data = block.split(/\r?\n/).filter(function (l) { return l.indexOf("data:") === 0; }).map(function (l) { return l.slice(5).trim(); }).join("\n");
          if (data) onData(data);
        });
        return pump();
      });
    }
    return pump();
  }
  function httpError(res, who) {
    return res.text().then(function (t) {
      var m = t;
      try { var j = JSON.parse(t); m = (j.error && (j.error.message || j.error.type)) || t; } catch (e) { /* not JSON */ }
      var e2 = new Error(res.status === 401 || res.status === 403 ? who + T(" rejected the key (", " کلید را نپذیرفت (") + N(res.status) + "): " + m
        : res.status === 429 ? who + T(" says there are too many requests or the account is out of credit. ", ": درخواست‌ها زیاد است یا اعتبارِ حساب تمام شده. ") + m
        : who + T(" returned an error (", " خطا داد (") + N(res.status) + "): " + m);
      e2.status = res.status;
      throw e2;
    });
  }
  function askAnthropic(eng, system, context, messages, onText, signal, withFallbacks) {
    var body = {
      model: eng.model, max_tokens: 8192, stream: true,
      system: [{ type: "text", text: system }, { type: "text", text: context, cache_control: { type: "ephemeral", ttl: "1h" } }],
      messages: messages.map(function (m) { return { role: m.role, content: m.content }; }),
      cache_control: { type: "ephemeral" }
    };
    if (eng.model !== "claude-haiku-4-5") body.output_config = { effort: settings().depth === "deep" ? "high" : "low" };
    var headers = { "content-type": "application/json", "x-api-key": eng.key, "anthropic-version": "2023-06-01", "anthropic-dangerous-direct-browser-access": "true" };
    if (withFallbacks && eng.model === "claude-opus-5") { body.fallbacks = "default"; headers["anthropic-beta"] = "server-side-fallback-2026-07-01"; }
    var stop = "";
    return fetch("https://api.anthropic.com/v1/messages", { method: "POST", headers: headers, body: JSON.stringify(body), signal: signal }).then(function (res) {
      if (!res.ok) return httpError(res, "Anthropic");
      return readSSE(res, function (data) {
        var ev; try { ev = JSON.parse(data); } catch (e) { return; }
        if (ev.type === "content_block_delta" && ev.delta && ev.delta.type === "text_delta") onText(ev.delta.text);
        else if (ev.type === "message_delta" && ev.delta && ev.delta.stop_reason) stop = ev.delta.stop_reason;
        else if (ev.type === "error") throw new Error("Anthropic: " + (ev.error && ev.error.message || "error"));
      }).then(function () {
        if (stop === "refusal") onText("\n\n*" + T("The model declined to answer this.", "مدل از پاسخ به این پرسش خودداری کرد.") + "*");
        else if (stop === "max_tokens") onText("\n\n*(" + T("The answer was cut off at the length limit.", "پاسخ در سقفِ طول قطع شد.") + ")*");
      });
    }).catch(function (e) {
      // If the optional fallback setting is what failed, try once more without it.
      if (withFallbacks && eng.model === "claude-opus-5" && (e.status === 400 || e instanceof TypeError) && !(signal && signal.aborted))
        return askAnthropic(eng, system, context, messages, onText, signal, false);
      throw e;
    });
  }
  function askOpenAI(eng, system, context, messages, onText, signal) {
    var headers = { "content-type": "application/json" };
    if (eng.key) headers.Authorization = "Bearer " + eng.key;
    var body = { model: eng.model, stream: true,
      messages: [{ role: "system", content: system + "\n\n<page>\n" + context + "\n</page>" }].concat(messages.map(function (m) { return { role: m.role, content: m.content }; })) };
    if (!eng.model) delete body.model;
    return fetch(eng.base + "/chat/completions", { method: "POST", headers: headers, body: JSON.stringify(body), signal: signal }).then(function (res) {
      if (!res.ok) return httpError(res, eng.full ? T("The AI service", "سرویسِ هوش مصنوعی") : T("The free assistant", "دستیارِ رایگان"));
      return readSSE(res, function (data) {
        if (data === "[DONE]") return;
        var ev; try { ev = JSON.parse(data); } catch (e) { return; }
        var d = ev.choices && ev.choices[0] && ev.choices[0].delta;
        if (d && d.content) onText(d.content);
        if (ev.error) throw new Error(ev.error.message || "error");
      });
    });
  }
  function testKey(provider, key, base) {
    if (provider === "anthropic") {
      return fetch("https://api.anthropic.com/v1/models", { headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "anthropic-dangerous-direct-browser-access": "true" } })
        .then(function (r) { if (!r.ok) return httpError(r, "Anthropic"); return T("The key works.", "کلید کار می‌کند."); });
    }
    var url = (provider === "openai" ? "https://api.openai.com/v1" : (base || "").replace(/\/+$/, "")) + "/models";
    return fetch(url, { headers: key ? { Authorization: "Bearer " + key } : {} }).then(function (r) { if (!r.ok) return httpError(r, T("The service", "سرویس")); return T("The key works.", "کلید کار می‌کند."); });
  }

  /* ------------------------------------------------------------ the chat panel */
  var panel = null, abort = null, pendingQuote = "";
  var launcher = document.getElementById("ask");
  // the AI sign: the same sparkle as in the site bar (tools/site/build.py, icon "ai") and on the selection toolbar (notes.js)
  var AI_ICON = '<svg class="icon ai" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" stroke="none" d="M10 4.2c.95 5.2 3.6 7.85 8.8 8.8-5.2.95-7.85 3.6-8.8 8.8-.95-5.2-3.6-7.85-8.8-8.8 5.2-.95 7.85-3.6 8.8-8.8z"/><path fill="currentColor" stroke="none" d="M18.9 1.6c.4 2.2 1.3 3.1 3.5 3.5-2.2.4-3.1 1.3-3.5 3.5-.4-2.2-1.3-3.1-3.5-3.5 2.2-.4 3.1-1.3 3.5-3.5z"/></svg>';
  var SIGNS = { // the few other signs in the box
    send: "M12 19V5M6 11l6-6 6 6", close: "M7 7l10 10M17 7L7 17", on: "M5 12.5l4.5 4.5L19 7.5",
    copy: "M9 9h10v11H9zM5 15V4h10", save: "M7 4h10v16l-5-4-5 4z"
  };
  function sign(k) { return '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="' + SIGNS[k] + '"/></svg>'; }
  function named(t) { return ' aria-label="' + t + '" title="' + t + '"'; }
  var wantKey = false; // the reader asked to add a key in the box

  /* The box is after osareh's: until something is asked it is only a line to type in, and answers grow above that line. It
     has no title bar. Everything else is behind the sparkle: the style of the answers, a new conversation, the key. */
  function build() {
    panel = document.createElement("aside");
    panel.className = "chat bare";
    panel.setAttribute("aria-label", T("Study companion", "همراهِ مطالعه"));
    panel.hidden = true;
    panel.innerHTML =
      // a button, not a plain element: Chrome on Android moves a touch to the nearest thing that can be tapped
      '<button type="button" class="grip" aria-label="' + T("Move the box with the arrow keys", "جابه‌جا کردنِ کادر با کلیدهای جهت") + '" title="' +
      T("Drag the box to move it", "برای جابه‌جا کردن، کادر را بکشید") + '"></button>' +
      '<div class="msgs" aria-live="polite" hidden></div><div class="menu" id="chat-menu" hidden></div>' +
      '<div class="line"><div class="quote" hidden></div><div class="ask">' +
      '<button type="button" class="more" aria-expanded="false" aria-controls="chat-menu">' + AI_ICON + '</button>' +
      '<textarea rows="1" dir="' + (FA ? "rtl" : "ltr") + '" aria-label="' + T("Your question", "پرسشِ شما") + '"></textarea>' +
      '<button type="button" class="send" hidden>' + sign("send") + '</button>' +
      '<button type="button" class="x"' + named(T("Close (Esc)", "بستن (Esc)")) + '>' + sign("close") + '</button></div></div>';
    document.body.appendChild(panel);
    var ta = panel.querySelector("textarea");
    ta.addEventListener("keydown", function (e) {
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(); }
    });
    ta.addEventListener("input", function () { ta.style.height = "auto"; ta.style.height = Math.min(130, ta.scrollHeight) + "px"; paintSend(); });
    panel.addEventListener("change", function (e) { if (e.target.matches(".setup select[name=prov]")) paint(); });
    panel.addEventListener("click", clicked);
    ["wheel", "touchmove", "keydown"].forEach(function (ev) { panel.querySelector(".msgs").addEventListener(ev, function () { lead = false; }, { passive: true }); });
    movable();
  }
  function clicked(e) {
    if (panel.moving) { e.preventDefault(); return; } // the click that ends a drag
    if (e.target.closest(".x")) { close(); return; }
    if (e.target.closest(".send")) { if (abort) abort.abort(); else submit(); return; }
    if (e.target.closest(".more")) { openMenu(panel.querySelector(".menu").hidden); return; }
    var b = e.target.closest("[data-act]");
    if (!b) {
      if (!e.target.closest(".menu")) openMenu(false);
      if (e.target.closest(".ask")) panel.querySelector("textarea").focus({ preventScroll: true }); // a tap anywhere on the line is a tap on the line
      return;
    }
    var act = b.getAttribute("data-act"), i = +b.getAttribute("data-i"), ta = panel.querySelector("textarea"), c = chat(), st;
    if (act === "mode") { c.mode = b.getAttribute("data-mode"); saveChat(c); openMenu(false); paint(); }
    else if (act === "depth") { st = settings(); st.depth = st.depth === "deep" ? "quick" : "deep"; saveSettings(st); openMenu(true); }
    else if (act === "grow") { glide(); panel.classList.toggle("tall"); openMenu(false); }
    else if (act === "home") { openMenu(false); goHome(); }
    else if (act === "new") { if (abort) abort.abort(); wantKey = false; saveChat({ mode: c.mode, messages: [] }); openMenu(false); paint(); }
    else if (act === "key") { // signed in but no key yet: set it up right here, without leaving the page
      if (!signedIn() || engine().full) return;
      e.preventDefault(); wantKey = true; openMenu(false); paint();
    }
    else if (act === "copy") { if (navigator.clipboard) navigator.clipboard.writeText(c.messages[i].content).catch(function () {}); done(b, T("Copied", "رونوشت شد")); }
    else if (act === "save") { saveToNotes(c.messages[i - 1], c.messages[i]); done(b, T("Saved", "ذخیره شد")); }
    else if (act === "unquote") { pendingQuote = ""; paint(); }
    else if (act === "retry") {
      var lastUser = null;
      while (c.messages.length && c.messages[c.messages.length - 1].role === "assistant") c.messages.pop();
      if (c.messages.length) lastUser = c.messages.pop();
      saveChat(c);
      if (lastUser) { ta.value = lastUser.content; submit(); }
    }
    else if (act === "setup") {
      var f = panel.querySelector(".setup"), prov = f.querySelector("[name=prov]").value, key = f.querySelector("[name=key]").value.trim();
      var model = f.querySelector("[name=model]").value.trim(), msg = f.querySelector(".msg");
      if (!key) { msg.textContent = T("Paste your key first.", "نخست کلید را بچسبانید."); return; }
      var kind = prov === "openrouter" ? "compat" : prov;
      st = settings();
      st.provider = kind; st.keys[kind] = key;
      if (model) st.models[kind] = model;
      if (prov === "openrouter") st.base = "https://openrouter.ai/api/v1";
      msg.textContent = T("Checking the key…", "در حال بررسیِ کلید…");
      testKey(kind, key, st.base).then(function () { wantKey = false; saveSettings(st); paint(); },
        function (err) { msg.textContent = err instanceof TypeError ? T("Could not reach the service.", "به سرویس دسترسی نشد.") : err.message; });
    }
  }
  function done(b, said) { b.innerHTML = sign("on"); b.title = said; b.setAttribute("aria-label", said); }

  /* ---- the menu behind the sparkle */
  function openMenu(on) {
    var m = panel.querySelector(".menu");
    if (on) m.innerHTML = menuHTML();
    m.hidden = !on;
    panel.classList.toggle("menu-on", on); // it takes the place of the conversation while it is open
    panel.querySelector(".more").setAttribute("aria-expanded", String(on));
    shape();
  }
  function menuHTML() {
    var c = chat(), eng = engine(), out = "";
    function row(act, text, on, more) { // on: true or false for a choice, null for a plain command
      return '<button type="button" data-act="' + act + '"' + (on === null ? "" : ' aria-pressed="' + on + '"') + (more || "") + ">" + (on ? sign("on") : "<i></i>") + "<span>" + text + "</span></button>";
    }
    Object.keys(MODES).forEach(function (k) { out += row("mode", MODES[k].label, k === (c.mode || "explain"), ' data-mode="' + k + '" title="' + esc(MODES[k].hint) + '"'); });
    out += "<hr>";
    if (eng.kind === "anthropic" && eng.model !== "claude-haiku-4-5") out += row("depth", T("Think longer", "پاسخِ دقیق‌تر"), settings().depth === "deep");
    if (c.messages.length) out += row("grow", T("Larger box", "کادرِ بزرگ‌تر"), panel.classList.contains("tall")) + row("new", T("New conversation", "گفت‌وگوی تازه"), null);
    if (at) out += row("home", T("Back to its corner", "برگشتن به گوشه"), null);
    return out + '<a data-act="key" href="' + HOME + 'account/#ai"><i></i><span>' + T("Settings", "تنظیمات") + '</span><small dir="auto">' +
      esc(eng.kind === "handoff" ? "ChatGPT / Claude" : eng.label) + "</small></a>";
  }

  /* ---- floating: hold the box at any spot that has no text in it; it follows the hand and stays where it is let go.
     Its place is a share of the free room, across and down, from 0 to 1 (--fx and --fy in the styles). So it is never outside
     the window, whatever its size, and answers grow into the larger space: near the bottom upwards, near the top downwards. */
  var POS = "epis-ai-pos", CORNER = { fx: FA ? 0 : 1, fy: 1 }, at = json(POS, null), drag = null, gliding = 0;
  if (at && typeof at.fx !== "number") at = null; // a place kept by an earlier version
  function put() {
    var p = at || CORNER;
    panel.style.setProperty("--fx", p.fx);
    panel.style.setProperty("--fy", p.fy);
    panel.style.transform = "";
  }
  function glide() { // the next change of place or width is a short movement, not a jump
    panel.classList.add("glide");
    clearTimeout(gliding);
    gliding = setTimeout(function () { panel.classList.remove("glide"); }, 280);
  }
  // The free room, measured from the styles (.chat-room); with `all`, the whole window.
  function room(all) {
    var i = document.createElement("i"), r;
    i.className = "chat-room";
    ["--t", "--b"].forEach(function (k) { var v = panel.style.getPropertyValue(k); if (v) i.style.setProperty(k, v); });
    if (all) i.style.left = i.style.right = i.style.top = i.style.bottom = "0";
    document.body.appendChild(i);
    r = i.getBoundingClientRect();
    i.remove();
    return r;
  }
  function keep(left, top, w, h, free) { // from now on it lives here
    var x = free.width - w, y = free.height - h, old = at || CORNER;
    function share(v) { return Math.round(Math.max(0, Math.min(1, v)) * 1e4) / 1e4; }
    at = { fx: x > 4 ? share((left - free.left) / x) : old.fx, fy: y > 4 ? share((top - free.top) / y) : old.fy };
    set(POS, JSON.stringify(at));
    put();
  }
  function goHome() {
    at = null;
    try { localStorage.removeItem(POS); } catch (e) { /* ignore */ }
    glide();
    put();
  }
  function movable() {
    var ta = panel.querySelector("textarea");
    // Typed text, links, the menu and the key form keep their own touches. An answer that fits goes along with a finger; a
    // longer one scrolls. With a mouse, answers are for selecting.
    function handle(e) {
      var t = e.target;
      if (t.closest("a, .menu, .setup")) return false;
      if (t.closest("textarea")) return !ta.value;
      if (t.closest(".msgs")) return e.pointerType !== "mouse" && panel.classList.contains("fits");
      return true;
    }
    function follow() { // only the picture of the box is shifted: no layout, so it keeps up with the hand
      var d = drag, p = at || CORNER;
      if (!d || !d.on) return;
      d.frame = 0;
      panel.style.transform = "translate(calc(" + -100 * p.fx + "% + " + Math.max(d.free.left - d.r.left, Math.min(d.free.right - d.r.right, d.nx - d.x)) +
        "px),calc(" + -100 * p.fy + "% + " + Math.max(d.free.top - d.r.top, Math.min(d.free.bottom - d.r.bottom, d.ny - d.y)) + "px))";
    }
    function finish() {
      var d = drag, r;
      if (d && d.on) { cancelAnimationFrame(d.frame); follow(); }
      drag = null;
      if (!d || !d.on) return;
      panel.moving = true;
      setTimeout(function () { panel.moving = false; }, 50);
      r = panel.getBoundingClientRect();
      keep(r.left, r.top, r.width, r.height, d.free);
      panel.classList.remove("drag");
    }
    panel.addEventListener("pointerdown", function (e) {
      if (e.button || !e.isPrimary) return;
      if (drag) finish(); // one whose end got lost
      if (handle(e)) drag = { id: e.pointerId, touch: e.pointerType !== "mouse", text: !!e.target.closest(".msgs"), t: e.timeStamp, x: e.clientX, y: e.clientY, on: false };
    });
    window.addEventListener("pointermove", function (e) {
      var d = drag;
      if (!d || e.pointerId !== d.id) return;
      if (!d.touch && !e.buttons) { finish(); return; } // the button was let go outside the window
      if (!d.on) {
        if (Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y) < (d.touch ? 8 : 4)) return;
        if (d.text && e.timeStamp - d.t > 350) { drag = null; return; } // held first: that is selecting words
        d.on = true;
        d.x = e.clientX; d.y = e.clientY; // it starts from where the hand is now, without a jump
        panel.classList.remove("glide");
        panel.classList.add("drag");
        d.r = panel.getBoundingClientRect();
        d.free = room();
        if (!d.touch) try { panel.setPointerCapture(d.id); } catch (x) { /* the pointer is gone */ }
      }
      d.nx = e.clientX; d.ny = e.clientY;
      if (!d.frame) d.frame = requestAnimationFrame(follow);
    });
    ["pointerup", "pointercancel"].forEach(function (ev) {
      window.addEventListener(ev, function (e) { if (drag && e.pointerId === drag.id) finish(); });
    });
    // the page must not scroll under the finger that moves the box
    panel.addEventListener("touchmove", function (e) { if (drag && (drag.on || !drag.text) && e.cancelable) e.preventDefault(); }, { passive: false });
    panel.addEventListener("mousedown", function (e) { if (!e.target.closest("textarea, .msgs, .menu, .setup")) e.preventDefault(); }); // the cursor stays in the line
    panel.querySelector(".grip").addEventListener("keydown", function (e) {
      var step = { ArrowLeft: [-40, 0], ArrowRight: [40, 0], ArrowUp: [0, -40], ArrowDown: [0, 40] }[e.key], p = at || CORNER, f, w, h;
      if (!step) return;
      e.preventDefault();
      f = room(); w = panel.offsetWidth; h = panel.offsetHeight;
      glide();
      keep(f.left + p.fx * (f.width - w) + step[0], f.top + p.fy * (f.height - h) + step[1], w, h, f);
    });
    ta.addEventListener("focus", function () { glide(); panel.classList.add("writing"); keyboard(); });
    ta.addEventListener("blur", function () { glide(); panel.classList.remove("writing"); keyboard(); });
  }
  // The keyboard of a phone or tablet covers the lower part of the window: while you type, the free room ends above it.
  function keyboard() {
    var vv = window.visualViewport, el = document.activeElement, w, up = 0, down = 0;
    if (!panel || panel.hidden || (drag && drag.on)) return;
    if (vv && vv.scale < 1.02 && panel.contains(el) && /^(TEXTAREA|INPUT)$/.test(el.tagName)) {
      w = room(true);
      up = vv.offsetTop - w.top;
      down = w.bottom - vv.offsetTop - vv.height;
    }
    if (down > 80) {
      panel.style.setProperty("--t", Math.round(Math.max(0, up)) + "px");
      panel.style.setProperty("--b", Math.round(down) + "px");
    } else { panel.style.removeProperty("--t"); panel.style.removeProperty("--b"); }
  }
  // In a wide window the box is as wide as the empty margin beside the text: in its corner it covers none of it.
  function fitWidth() {
    var text = article ? article.querySelector(".prose") : document.querySelector(".cpage .entry"), r, free;
    if (!panel || panel.hidden) return;
    panel.style.removeProperty("--w");
    if (text) {
      r = text.getBoundingClientRect();
      free = FA ? r.left : document.documentElement.clientWidth - r.right;
      if (free >= 296) panel.style.setProperty("--w", Math.round(Math.min(340, free - 28)) + "px");
    }
    fits();
  }
  function fits() { var b = panel.querySelector(".msgs"); panel.classList.toggle("fits", b.scrollHeight <= b.clientHeight + 1); }
  window.addEventListener("resize", fitWidth);
  if (window.visualViewport) {
    window.visualViewport.addEventListener("resize", function () { if (panel && !panel.hidden && !drag) { glide(); keyboard(); } });
    window.visualViewport.addEventListener("scroll", keyboard);
  }

  /* ---- opening and putting away */
  // The sign in the site bar tells what a closed box is doing: an answer is on its way ("busy") or has come ("ready").
  function signal(what) {
    if (!launcher) return;
    launcher.classList.toggle("busy", what === "busy");
    launcher.classList.toggle("ready", what === "ready");
  }
  function open() {
    if (!panel) build();
    signal("");
    panel.hidden = false;
    document.body.classList.add("chat-open");
    if (launcher) launcher.setAttribute("aria-expanded", "true");
    put();
    fitWidth();
    paint();
    keyboard();
    // On phones, don't pop the keyboard up over the answer; tap the box to type.
    if (!matchMedia("(pointer: coarse)").matches) setTimeout(function () { panel.querySelector("textarea").focus({ preventScroll: true }); }, 50);
  }
  function close(keepFocus) {
    if (!panel || panel.hidden) return;
    openMenu(false);
    panel.hidden = true;
    wantKey = false;
    document.body.classList.remove("chat-open");
    if (abort) signal("busy");
    if (!launcher) return;
    launcher.setAttribute("aria-expanded", "false");
    if (!keepFocus) launcher.focus({ preventScroll: true });
  }
  // It stays until you close it: with its ×, with Escape, or with the sign in the site bar. A click on the page only folds the menu.
  document.addEventListener("click", function (e) {
    if (panel && !panel.hidden && e.target.isConnected && !e.target.closest(".chat")) openMenu(false);
  });

  /* ---- drawing it */
  function shape() { // a bare line has round ends; with anything above it, it is a card
    panel.classList.toggle("bare", ["msgs", "menu", "quote"].every(function (k) { return panel.querySelector("." + k).hidden; }));
    fits();
  }
  // What would be sent now: the typed question or, with a passage or to start a quiz, a ready one.
  function question() {
    var t = panel.querySelector("textarea").value.trim(), c = chat();
    if (t) return t;
    if (pendingQuote) return T("Explain this passage.", "این متن را توضیح بده.");
    return c.mode === "quiz" && !c.messages.length ? T("Quiz me.", "از من بپرس.") : "";
  }
  function paintSend() {
    var b = panel.querySelector(".send"), t = abort ? T("Stop", "توقف") : T("Send", "فرستادن");
    b.hidden = !abort && !question();
    panel.classList.toggle("has-text", !!panel.querySelector("textarea").value);
    b.title = t;
    b.setAttribute("aria-label", t);
  }
  function msgHTML(m, i, isLast, busy) {
    if (m.role === "user") return '<div class="m u" dir="auto">' + md(m.content) + "</div>";
    if (m.handoff) return '<div class="m a">' + handoffHTML(m.handoff, isLast) + "</div>";
    var html = '<div class="m a">' + (m.content ? md(m.content) : '<span class="typing" aria-label="' + T("Thinking", "در حال فکر") + '"><i></i><i></i><i></i></span>');
    if (m.content && !(isLast && busy)) {
      html += '<div class="acts">' + (m.error ? (isLast ? '<button type="button" class="again" data-act="retry">' + T("Try again", "دوباره") + "</button>" : "")
        : '<button type="button" data-act="copy" data-i="' + i + '"' + named(T("Copy", "رونوشت")) + ">" + sign("copy") + "</button>" +
          '<button type="button" data-act="save" data-i="' + i + '"' + named(T("Save to notebook", "ذخیره در دفترچه")) + ">" + sign("save") + "</button>") + "</div>";
    }
    return html + "</div>";
  }
  // An answer is read from its beginning: the last question goes to the top of the box, and the answer runs on below it.
  var lead = true; // until the reader scrolls
  function toQuestion() {
    var box = panel.querySelector(".msgs"), qs = box.querySelectorAll(".m.u"), q = qs[qs.length - 1];
    if (q && lead) box.scrollTop += q.getBoundingClientRect().top - box.getBoundingClientRect().top - 4;
  }
  function updateLast() {
    // While an answer streams in, redraw only that message.
    if (panel.hidden) return;
    var box = panel.querySelector(".msgs"), c = chat(), els = box.querySelectorAll(".m");
    if (!els.length) return paint();
    var m = c.messages[c.messages.length - 1];
    var tmp = document.createElement("div");
    tmp.innerHTML = msgHTML(m, c.messages.length - 1, true, !!abort);
    els[els.length - 1].replaceWith(tmp.firstChild);
    fits();
    toQuestion();
  }
  function setupHTML() {
    var prov = (panel.querySelector(".setup select[name=prov]") || {}).value || "anthropic";
    var modelField = prov === "anthropic"
      ? '<select name="model" aria-label="' + T("Model", "مدل") + '">' + MODELS.anthropic.map(function (m) { return '<option value="' + m.id + '">' + m.name + "</option>"; }).join("") + "</select>"
      : '<input name="model" dir="ltr" aria-label="' + T("Model", "مدل") + '" placeholder="' + (prov === "openai" ? "gpt-5-mini" : T("model name, e.g. from openrouter.ai/models", "نامِ مدل، مثلاً از openrouter.ai/models")) + '" autocomplete="off">';
    return '<div class="setup"><p>' + T("Add your own API key once to get answers here. It is saved to your Google Drive, so every device you sign in on has it.",
      "یک بار کلیدِ API خودتان را وارد کنید تا همین‌جا پاسخ بگیرید. کلید در گوگل‌درایوتان ذخیره می‌شود و در هر دستگاهی که با آن وارد شوید در دسترس است.") + "</p>" +
      '<div class="row"><select name="prov" aria-label="' + T("Provider", "سرویس‌دهنده") + '">' +
      [["anthropic", "Claude"], ["openai", "ChatGPT"], ["openrouter", "OpenRouter"]].map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === prov ? " selected" : "") + ">" + o[1] + "</option>"; }).join("") +
      "</select>" + modelField + '</div><div class="row"><input name="key" type="password" dir="ltr" autocomplete="off" spellcheck="false" aria-label="' + T("API key", "کلیدِ API") + '" placeholder="' + T("Paste your API key", "کلیدِ API را بچسبانید") + '">' +
      '<button type="button" data-act="setup">' + T("Save", "ذخیره") + '</button></div><p class="msg">' + T("Tip: give the key a monthly spending limit with the provider.", "نکته: نزدِ سرویس‌دهنده برای کلید سقفِ هزینهٔ ماهانه بگذارید.") + "</p></div>";
  }
  function paint() {
    if (!panel || panel.hidden) return;
    var c = chat(), eng = engine(), mode = MODES[c.mode] ? c.mode : "explain";
    var box = panel.querySelector(".msgs"), q = panel.querySelector(".quote"), more = panel.querySelector(".more");
    if (eng.full || !signedIn()) wantKey = false;
    box.innerHTML = wantKey ? setupHTML()
      : c.messages.length ? c.messages.map(function (m, i) { return msgHTML(m, i, i === c.messages.length - 1, !!abort); }).join("")
      // a free assistant on the page (ai-config.js) is named here, as the privacy page says
      : eng.kind === "openai" && !eng.full ? '<p class="fine">' + T("Answers come from ", "پاسخ‌ها از ") + "<b>" + esc(eng.label) + "</b>" + T(", which sees only the section you are reading.", " است که فقط بخشی را که می‌خوانید می‌بیند.") + "</p>" : "";
    box.hidden = !box.innerHTML;
    lead = true;
    if (!wantKey) toQuestion();
    q.hidden = !pendingQuote;
    if (pendingQuote) q.innerHTML = '<span dir="auto">' + esc(pendingQuote.slice(0, 220)) + (pendingQuote.length > 220 ? "…" : "") + '</span><button type="button" data-act="unquote"' + named(T("Remove passage", "حذفِ متن")) + ">" + sign("close") + "</button>";
    panel.querySelector("textarea").placeholder = mode === "quiz" && c.messages.length ? T("Your answer…", "پاسخِ شما…") : MODES[mode].ask;
    more.classList.toggle("moded", mode !== "explain");
    more.title = T("Options", "گزینه‌ها") + (mode === "explain" ? "" : " · " + MODES[mode].label);
    more.setAttribute("aria-label", more.title);
    paintSend();
    shape();
  }
  function saveToNotes(q, a) {
    if (!window.EpisNotes || !a) return;
    var d = window.EpisNotes.load(), now = Date.now(), id = "ai" + now.toString(36);
    d.items[id] = { id: id, type: "ai", page: pageKey, pageTitle: pageTitle(), pageLabel: article ? T("Chapter", "فصل") : T("Concept", "مفهوم"),
      href: pageKey + ".html", q: q ? q.content : "", a: a.content, created: now, updated: now };
    window.EpisNotes.save(d);
  }
  function handoff(question) {
    var sec = currentSection();
    var prompt = FA
      ? (MODE_RULES[chat().mode] ? MODE_RULES[chat().mode] + "\n\n" : "") +
        "دارم «" + pageTitle() + "» را در کتابِ «تسلط بر معرفت‌شناسی» می‌خوانم (" + location.href.split("#")[0] + ")" +
        (sec.title && article ? "، بخشِ «" + sec.title + "»" : "") + ".\n\n" +
        (pendingQuote ? "متن:\n«" + pendingQuote + "»\n\n" : "متنی که می‌خوانم:\n\"\"\"\n" + sec.text.slice(0, 2500) + "\n\"\"\"\n\n") +
        "پرسشِ من: " + question + "\n\nلطفاً به فارسی پاسخ بده."
      : (MODE_RULES[chat().mode] ? MODE_RULES[chat().mode] + "\n\n" : "") +
      "I'm studying \"" + pageTitle() + "\" in Mastering Epistemology (" + location.href.split("#")[0] + ")" +
      (sec.title && article ? ", section \"" + sec.title + "\"" : "") + ".\n\n" +
      (pendingQuote ? "The passage:\n\"" + pendingQuote + "\"\n\n" : "Here is the text I'm reading:\n\"\"\"\n" + sec.text.slice(0, 2500) + "\n\"\"\"\n\n") +
      "My question: " + question;
    if (navigator.clipboard) navigator.clipboard.writeText(prompt).catch(function () {});
    return prompt.slice(0, 6000);
  }
  function handoffHTML(prompt, isLast) {
    var q = encodeURIComponent(prompt);
    function go(name, url) { return '<a class="btn" target="_blank" rel="noopener" href="' + url + q + '">' + name + "</a>"; }
    return '<div class="handoff"><p>' + T("Your question is ready, with the passage. Open it in:", "پرسشتان همراه با متن آماده است. در کدام باز شود؟") + "</p>" +
      go("ChatGPT", "https://chatgpt.com/?q=") + go("Claude", "https://claude.ai/new?q=") +
      (isLast ? '<p class="fine">' + T("If it opens empty, paste the question (it is already copied). For answers right here, ", "اگر خالی باز شد، پرسش را بچسبانید (رونوشت شده است). برای گرفتنِ پاسخ در همین‌جا، ") +
        '<a data-act="key" href="' + HOME + 'account/#ai">' + T("add your own key", "کلیدِ خودتان را بیفزایید") + "</a>.</p>" : "") + "</div>";
  }
  function submit() {
    var ta = panel.querySelector("textarea"), text = question();
    if (!text || abort) return;
    wantKey = false;
    openMenu(false);
    ta.value = ""; ta.style.height = "auto";
    var c = chat(), eng = engine();
    var content = pendingQuote ? T("About this passage:", "دربارهٔ این متن:") + "\n> " + pendingQuote.replace(/\n+/g, " ") + "\n\n" + text : text;
    c.messages.push({ role: "user", content: content, t: Date.now() });
    if (eng.kind === "handoff") {
      c.messages.push({ role: "assistant", content: "", handoff: handoff(text), t: Date.now() });
      pendingQuote = "";
      saveChat(c); paint();
      return;
    }
    pendingQuote = "";
    var reply = { role: "assistant", content: "", t: Date.now() };
    c.messages.push(reply);
    saveChat(c);
    abort = new AbortController();
    live = c;
    paint();
    var sec = currentSection();
    var context = "Page: " + pageTitle() + " (" + location.href.split("#")[0] + ")\n\n" +
      (eng.full ? fullText() : "Section: " + sec.title + "\n\n" + sec.text);
    var history = c.messages.slice(0, -1).filter(function (m) { return !m.handoff && !m.error; }).slice(-16);
    panel.classList.add("busy");
    var last = 0;
    var onText = function (t) {
      reply.content += t;
      if (Date.now() - last > 80) { last = Date.now(); updateLast(); }
    };
    var ask = eng.kind === "anthropic" ? askAnthropic(eng, systemPrompt(c.mode), context, history, onText, abort.signal, true)
      : askOpenAI(eng, systemPrompt(c.mode), context, history, onText, abort.signal);
    ask.catch(function (e) {
      if (e.name === "AbortError") { var st = "*(" + T("stopped", "متوقف شد") + ")*"; reply.content += reply.content ? "\n\n" + st : st; return; }
      reply.error = true;
      reply.content += (reply.content ? "\n\n" : "") + T("**Couldn't get an answer.** ", "**پاسخی دریافت نشد.** ") +
        (e instanceof TypeError ? T("The service could not be reached (check your connection, or whether the service allows requests from a web page).",
          "به سرویس دسترسی نشد (اتصالتان را بررسی کنید، یا اینکه آیا سرویس درخواست از صفحهٔ وب را می‌پذیرد).") : e.message);
    }).then(function () {
      abort = null;
      live = null;
      panel.classList.remove("busy");
      if (!reply.content) reply.content = "*(" + T("no answer", "بی‌پاسخ") + ")*";
      saveChat(c); updateLast(); paintSend();
      if (panel.hidden) signal("ready");
    });
  }

  window.EpisAI = {
    open: open,
    explain: function (text) {
      pendingQuote = text.trim();
      open();
      if (abort) return;
      panel.querySelector("textarea").value = T("Explain this in simple terms and say why it matters here.", "این را به زبانِ ساده توضیح بده و بگو چرا اینجا اهمیت دارد.");
      submit();
    }
  };
  if (launcher) launcher.addEventListener("click", function () { if (panel && !panel.hidden) close(); else open(); });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && panel && !panel.hidden && !e.defaultPrevented) { if (panel.querySelector(".menu").hidden) close(); else openMenu(false); return; }
    if ((e.key === "i" || e.key === "I") && launcher && !/INPUT|TEXTAREA|SELECT/.test(e.target.tagName) && !e.metaKey && !e.ctrlKey && !e.altKey) { e.preventDefault(); open(); }
  });
  document.addEventListener("epis:account", paint);
  document.addEventListener("epis:ai", paint);

  /* ------------------------------------------------------------ settings on the "My study" page */
  var host = document.getElementById("ai-settings");
  if (!host) return;
  function renderSettings() {
    var s = settings(), inAcc = signedIn();
    if (!inAcc) {
      host.innerHTML = "<p>" + T("Signed out, the chat on every chapter uses the free option: ", "بی‌ورود، گفت‌وگوی هر فصل از گزینهٔ رایگان استفاده می‌کند: ") +
        (CONFIG.freeBase ? "<b>" + esc(CONFIG.freeName || T("the free assistant", "دستیارِ رایگان")) + "</b>" + T(", which sees the section you are reading.", "، که بخشی را که می‌خوانید می‌بیند.")
          : T("your question and the passage are prepared for the free ChatGPT or Claude website.", "پرسش و متنِ شما برای وبگاهِ رایگانِ ChatGPT یا Claude آماده می‌شود.")) +
        "</p><p>" + T("Sign in above to use your own Claude or ChatGPT key. The chat then reads the whole chapter, answers right on the page, and your key is kept in your Google Drive so you only enter it once.",
          "بالاتر وارد شوید تا از کلیدِ Claude یا ChatGPT خودتان استفاده کنید. آن‌وقت گفت‌وگو کلِ فصل را می‌خواند، همین‌جا روی صفحه پاسخ می‌دهد و کلیدتان در گوگل‌درایو نگه داشته می‌شود تا فقط یک بار واردش کنید.") + "</p>";
      return;
    }
    var p = s.provider;
    var models = p === "anthropic"
      ? '<select id="ai-model">' + MODELS.anthropic.map(function (m) { return '<option value="' + m.id + '"' + ((s.models.anthropic || "claude-opus-5") === m.id ? " selected" : "") + ">" + m.name + "</option>"; }).join("") + "</select>"
      : '<input id="ai-model" dir="ltr" list="ai-models" value="' + esc(s.models[p] || (p === "openai" ? "gpt-5-mini" : "")) + '" placeholder="' + (p === "openai" ? "gpt-5-mini" : T("model name", "نامِ مدل")) + '" autocomplete="off">' +
        '<datalist id="ai-models">' + (p === "openai" ? MODELS.openai.map(function (m) { return '<option value="' + m + '">'; }).join("") : "") + "</datalist>";
    var note = p === "anthropic" ? (MODELS.anthropic.filter(function (m) { return m.id === (s.models.anthropic || "claude-opus-5"); })[0] || {}).note
      : p === "openai" ? T("Type any model your OpenAI account can use. Prices are on openai.com/api/pricing.", "نامِ هر مدلی را که حسابِ OpenAI شما به آن دسترسی دارد بنویسید. قیمت‌ها در openai.com/api/pricing آمده است.")
      : T("Any service that speaks the OpenAI chat format and allows requests from web pages: OpenRouter (https://openrouter.ai/api/v1), or Ollama or LM Studio on your own computer (for example http://localhost:11434/v1).",
        "هر سرویسی که قالبِ گفت‌وگوی OpenAI را می‌فهمد و درخواست از صفحهٔ وب را می‌پذیرد: OpenRouter (https://openrouter.ai/api/v1)، یا Ollama یا LM Studio روی رایانهٔ خودتان (برای نمونه http://localhost:11434/v1).");
    host.innerHTML =
      '<div class="seg" role="group" aria-label="' + T("Provider", "سرویس‌دهنده") + '">' +
      [["anthropic", "Claude"], ["openai", "ChatGPT"], ["compat", T("Other", "دیگر")]].map(function (o) {
        return '<button type="button" data-prov="' + o[0] + '" aria-pressed="' + (p === o[0]) + '">' + o[1] + "</button>";
      }).join("") + "</div>" +
      (p === "compat" ? "<label>" + T("Service address", "نشانیِ سرویس") + '<input id="ai-base" dir="ltr" value="' + esc(s.base || "") + '" placeholder="https://openrouter.ai/api/v1"></label>' : "") +
      "<label>" + T("API key", "کلیدِ API") + '<span class="keyrow"><input id="ai-key" type="password" dir="ltr" autocomplete="off" spellcheck="false" value="' + esc(s.keys[p] || "") + '" placeholder="' +
      (p === "anthropic" ? "sk-ant-…" : p === "openai" ? "sk-…" : T("optional for local services", "برای سرویس‌های محلی اختیاری")) + '"><button type="button" data-act="show">' + T("Show", "نمایش") + "</button></span></label>" +
      "<label>" + T("Model", "مدل") + models + "</label>" + '<p class="fine">' + esc(note || "") + "</p>" +
      '<div class="acc-actions"><button type="button" class="btn primary" data-act="save">' + T("Save", "ذخیره") + '</button><button type="button" class="btn" data-act="test">' + T("Test the key", "آزمودنِ کلید") + "</button>" +
      (s.keys[p] ? '<button type="button" class="btn" data-act="remove">' + T("Remove key", "حذفِ کلید") + "</button>" : "") + '</div><p class="ai-msg" aria-live="polite"></p>' +
      '<p class="fine">' + T("Get a key at ", "کلید را از ") + (p === "openai" ? '<a href="https://platform.openai.com/api-keys" target="_blank" rel="noopener">platform.openai.com</a>'
        : '<a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noopener">console.anthropic.com</a>') +
      T(". Give it a monthly spending limit. The key goes only to that provider, straight from your browser, and is stored in your Google Drive's private app folder and in this browser until you sign out.",
        " بگیرید و برایش سقفِ هزینهٔ ماهانه بگذارید. کلید فقط، مستقیم از مرورگرتان، به همان سرویس‌دهنده فرستاده می‌شود و تا وقتی خارج نشده‌اید در پوشهٔ خصوصیِ برنامه در گوگل‌درایو و در همین مرورگر می‌ماند.") + "</p>";
  }
  host.addEventListener("click", function (e) {
    var b = e.target.closest("button");
    if (!b) return;
    var s = settings(), msg = host.querySelector(".ai-msg");
    if (b.hasAttribute("data-prov")) { s.provider = b.getAttribute("data-prov"); saveSettings(s); renderSettings(); return; }
    var act = b.getAttribute("data-act");
    var key = host.querySelector("#ai-key"), model = host.querySelector("#ai-model"), base = host.querySelector("#ai-base");
    if (act === "show") { key.type = key.type === "password" ? "text" : "password"; b.textContent = key.type === "password" ? T("Show", "نمایش") : T("Hide", "پنهان"); }
    else if (act === "save") {
      s.keys[s.provider] = key.value.trim();
      s.models[s.provider] = model.value.trim();
      if (base) s.base = base.value.trim();
      saveSettings(s);
      renderSettings();
      host.querySelector(".ai-msg").textContent = T("Saved.", "ذخیره شد.") + (window.EpisAccount && window.EpisAccount.token() ? T(" It will sync to your Google Drive.", " با گوگل‌درایو همگام می‌شود.") : "");
    } else if (act === "test") {
      msg.textContent = T("Testing…", "در حال آزمودن…");
      testKey(s.provider, key.value.trim(), base ? base.value.trim() : s.base).then(function (m) { msg.textContent = m; },
        function (err) { msg.textContent = err instanceof TypeError ? T("Could not reach the service from this page.", "از این صفحه به سرویس دسترسی نشد.") : err.message; });
    } else if (act === "remove") { delete s.keys[s.provider]; saveSettings(s); renderSettings(); }
  });
  document.addEventListener("epis:account", renderSettings);
  document.addEventListener("epis:ai", function () { if (!host.contains(document.activeElement)) renderSettings(); });
  renderSettings();
})();
