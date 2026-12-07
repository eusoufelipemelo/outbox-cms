// GET /placar.js — script do Placar de Presença no Google, para o site do cliente:
//   <script src="https://cms.outboxgroup.com.br/placar.js" data-site="cliente.com.br" defer></script>
//
// Conta, sem cookies e sem guardar quem é o visitante:
// - uma visita por sessão, com a origem (Google, Perfil da Empresa, IAs, outras buscas, redes, direto);
// - cada clique em WhatsApp, telefone, e-mail ou rota, e cada envio de formulário.
// Botões que abrem o WhatsApp por código (sem <a href>) podem chamar window.outboxContato("whatsapp").
// Um formulário com data-obx-ignore não conta. Envia por sendBeacon depois que a página carrega
// (não pesa no PageSpeed). Em localhost não envia nada.

const SCRIPT = String.raw`/*! OutBox Placar v1 */
(function () {
  "use strict";
  var s = document.currentScript;
  if (!s) { var all = document.querySelectorAll('script[src*="/placar.js"]'); s = all[all.length - 1]; }
  if (!s || window.__obxPlacar) return;
  window.__obxPlacar = 1;
  var host = location.hostname.replace(/^www\./, "");
  if (!host || host === "localhost" || /^(127\.|10\.|192\.168\.)/.test(host) || /\.local$/.test(host)) return;
  var site = s.getAttribute("data-site") || host;
  var api;
  try { api = new URL(s.src, location.href).origin + "/api/v1/sinal?site=" + encodeURIComponent(site); } catch (e) { return; }

  function classify() {
    var q, us = "", um = "", uc = "";
    try { q = new URLSearchParams(location.search); us = (q.get("utm_source") || "").toLowerCase(); um = (q.get("utm_medium") || "").toLowerCase(); uc = (q.get("utm_campaign") || "").toLowerCase(); } catch (e) {}
    if (/google/.test(us) && /perfil|gbp|business|maps|meu.?negocio|empresa/.test(uc + " " + um)) return "perfil";
    if (/chatgpt|openai|perplexity|gemini|copilot|claude/.test(us)) return "ia";
    var r = "";
    try { r = document.referrer ? new URL(document.referrer).hostname.toLowerCase().replace(/^www\./, "") : ""; } catch (e) {}
    if (r && r === host) return null;
    if (/chatgpt\.com|openai\.com|perplexity\.ai|gemini\.google|copilot\.microsoft|claude\.ai|meta\.ai|deepseek/.test(r)) return "ia";
    if (/(^|\.)google\.[a-z.]+$/.test(r) || r === "maps.app.goo.gl") return "google";
    if (us === "google") return "google";
    if (/bing\.|duckduckgo|yahoo\.|ecosia|yandex|brave\.com/.test(r)) return "busca";
    if (/instagram|facebook|fb\.me|^t\.co$|twitter|x\.com|linkedin|lnkd|youtube|tiktok|pinterest|whatsapp|threads/.test(r) || /instagram|facebook|linkedin|tiktok|youtube|whatsapp/.test(us)) return "social";
    if (!r) return us ? "outros" : "direto";
    return "outros";
  }

  var st = null;
  try { st = JSON.parse(sessionStorage.getItem("obx_placar") || "null"); } catch (e) {}
  var fresh = !st;
  if (!st) {
    st = { s: classify() || "direto", l: location.pathname.slice(0, 200) };
    try { sessionStorage.setItem("obx_placar", JSON.stringify(st)); } catch (e) {}
  }

  function send(d) {
    d.s = st.s; d.l = st.l; d.p = location.pathname.slice(0, 200);
    var body = JSON.stringify(d);
    try { if (navigator.sendBeacon && navigator.sendBeacon(api, body)) return; } catch (e) {}
    try { fetch(api, { method: "POST", body: body, keepalive: true, mode: "no-cors", credentials: "omit" }); } catch (e) {}
  }

  if (fresh) {
    var visit = function () { send({ t: "v" }); };
    var later = function () { if (window.requestIdleCallback) window.requestIdleCallback(visit, { timeout: 5000 }); else setTimeout(visit, 2000); };
    if (document.readyState === "complete") later(); else window.addEventListener("load", later, { once: true });
  }

  function kindOf(a) {
    var h = (a.getAttribute("href") || "").trim().toLowerCase();
    if (h.indexOf("tel:") === 0) return "telefone";
    if (h.indexOf("mailto:") === 0) return "email";
    if (/wa\.me\/|api\.whatsapp\.com|whatsapp:\/\/|web\.whatsapp\.com|wa\.link\//.test(h)) return "whatsapp";
    if (/google\.[a-z.]+\/maps|maps\.google\.|goo\.gl\/maps|maps\.app\.goo\.gl|waze\.com|maps\.apple\.com/.test(h)) return "rota";
    return null;
  }

  var last = {};
  function hit(k) {
    var now = Date.now();
    if (last[k] && now - last[k] < 4000) return;
    last[k] = now;
    send({ t: "c", k: k });
  }

  function onClick(e) {
    var el = e.target, a = el && el.closest ? el.closest("a[href]") : null;
    if (!a) return;
    var k = kindOf(a);
    if (k) hit(k);
  }
  document.addEventListener("click", onClick, true);
  document.addEventListener("auxclick", onClick, true);
  document.addEventListener("submit", function (e) {
    var f = e.target;
    if (f && f.tagName === "FORM" && !f.hasAttribute("data-obx-ignore")) hit("formulario");
  }, true);
  window.outboxContato = function (k) { if (/^(whatsapp|telefone|email|rota|formulario)$/.test(k)) hit(k); };
})();
`;

const BODY = SCRIPT.replace(/[^\x00-\x7f]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);

export function GET() {
  return new Response(BODY, {
    headers: {
      "Content-Type": "application/javascript; charset=utf-8",
      "Cache-Control": "public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400",
      "Access-Control-Allow-Origin": "*",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
