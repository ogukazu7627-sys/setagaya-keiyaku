// 書式・ツールチップ・小さなグラフの部品
// 金額の単位はすべて「円」。表示するときに億円・万円へ直す

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nf = new Intl.NumberFormat('ja-JP');
export const num = n => nf.format(Math.round(n));

// 円 → { n: '1,949', u: '億円' }
export function yenParts(v) {
  const a = Math.abs(v);
  if (a >= 1e8) {
    const oku = v / 1e8;
    return { n: Math.abs(oku) >= 100 ? num(oku) : String(+oku.toFixed(1)), u: '億円' };
  }
  if (a >= 1e4) return { n: num(v / 1e4), u: '万円' };
  return { n: num(v), u: '円' };
}
export const yen = v => { const p = yenParts(v); return p.n + p.u; };
// 円 → 「173億8,540万円」（万円の位まで）
export function yenLong(v) {
  const man = Math.round(Math.abs(v) / 1e4), oku = Math.floor(man / 1e4), rest = man % 1e4;
  if (!man) return num(v) + '円';
  return (v < 0 ? '−' : '') + (oku ? num(oku) + '億' : '') + (rest ? num(rest) + '万' : '') + '円';
}
export const signed = v => (v > 0 ? '+' : v < 0 ? '−' : '±') + yen(Math.abs(v));
// 金額があるのに「0.0%」と出ないよう、まるめて0になるときは「0.1%未満」と書く
export function pct(v, total, d = 1) {
  if (!total) return '—';
  const x = v / total * 100, min = 10 ** -d;
  return v > 0 && x < min / 2 ? `${min.toFixed(d)}%未満` : x.toFixed(d) + '%';
}
export const reiwa = y => `令和${y - 2018}年度`;
// '2025-04-01' → 令和7年4月1日
export function jdate(s) {
  const [y, m, d] = s.split('-').map(Number);
  return `令和${y - 2018}年${m}月${d}日`;
}
export const days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5) + 1;
// 契約の長さを、ふだんの言葉で
export function span(a, b) {
  const n = days(a, b);
  if (n <= 45) return `${n}日間`;
  const m = Math.round(n / 30.44);
  return m < 12 ? `約${m}か月` : m % 12 === 0 ? `${m / 12}年間` : `約${Math.floor(m / 12)}年${m % 12}か月`;
}
export const sum = (rows, f = r => r.a) => rows.reduce((s, r) => s + (f(r) || 0), 0);
export function median(xs) {
  if (!xs.length) return 0;
  const a = [...xs].sort((x, y) => x - y), m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}
// さがすときの文字のそろえ方: 全角半角・大文字小文字・カタカナひらがなのちがいを無くす
export const norm = s => String(s || '').normalize('NFKC').toLowerCase().replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));

// ---- ツールチップ: data-tip="1行目\n2行目…"。1行目を強調する。値は textContent で入れる ----
const tipEl = () => document.getElementById('tooltip');
function showTip(text, x, y) {
  const el = tipEl();
  el.replaceChildren();
  text.split('\n').forEach((line, i) => {
    const d = document.createElement(i === 0 ? 'strong' : 'span');
    d.textContent = line;
    el.append(d);
  });
  el.hidden = false;
  const w = el.offsetWidth, h = el.offsetHeight;
  el.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, x + 14)) + 'px';
  el.style.top = (y + h + 28 > window.innerHeight ? y - h - 12 : y + 18) + 'px';
}
export const hideTip = () => { tipEl().hidden = true; };
export function initTips() {
  document.addEventListener('pointermove', e => {
    const t = e.target.closest?.('[data-tip]');
    if (t) showTip(t.dataset.tip, e.clientX, e.clientY); else hideTip();
  });
  document.addEventListener('focusin', e => {
    const t = e.target.closest?.('[data-tip]');
    if (t) { const r = t.getBoundingClientRect(); showTip(t.dataset.tip, r.left + r.width / 2, r.top + r.height / 2); }
  });
  document.addEventListener('focusout', hideTip);
  window.addEventListener('scroll', hideTip, { passive: true });
}

// ---- グラフ: どれも1つの色（--bar）で大きさだけを表す。色で種類を分けない ----
// 目もりの上限を、きりのよい数にする
export function niceMax(max) {
  if (max <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(max));
  return [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].map(x => x * p).find(x => x >= max);
}
// たての棒グラフ。items: [{ label, sub, v, v2, tip, hot, hatch, href }]。v2 は v の上に白ぬきで積む
export function columns(items, { fmt = yen, label = '', height = 190 } = {}) {
  const max = niceMax(Math.max(...items.map(i => i.v + (i.v2 || 0)), 0));
  const ticks = [1, 0.5, 0];
  return `<div class="cols${items.length <= 6 ? ' few' : ''}" role="img" aria-label="${esc(label)}" style="--h:${height}px">
    <div class="cols-grid" aria-hidden="true">${ticks.map(t => `<span style="--t:${t}"><i>${esc(fmt(max * t))}</i></span>`).join('')}</div>
    <div class="cols-bars">${items.map(i => {
      const tag = i.href ? 'a' : 'div';
      return `<${tag} class="col${i.hot ? ' hot' : ''}${i.hatch ? ' hatch' : ''}"${i.href ? ` href="${i.href}"` : ' tabindex="0"'} data-tip="${esc(i.tip || `${i.label}\n${fmt(i.v)}`)}">
        <span class="col-stack"><span class="col-val">${i.v + (i.v2 || 0) ? esc(fmt(i.v + (i.v2 || 0))) : ''}</span>${i.v2 ? `<span class="col-bar late" style="--v:${i.v2 / max}"></span>` : ''}<span class="col-bar" style="--v:${max ? i.v / max : 0}"></span></span>
        <span class="col-label">${esc(i.label)}${i.sub ? `<small>${esc(i.sub)}</small>` : ''}</span>
      </${tag}>`;
    }).join('')}</div>
  </div>`;
}
// よこの棒の一覧。items: [{ name, sub, v, href, tip, no }]
export function bars(items, { fmt = yen, max = Math.max(...items.map(i => i.v), 1), cls = '' } = {}) {
  return `<ol class="bars ${cls}">${items.map(i => `<li>
    <a class="bar-row" href="${i.href}" data-tip="${esc(i.tip || `${i.name}\n${fmt(i.v)}`)}">
      ${i.no != null ? `<span class="bar-no">${i.no}</span>` : ''}
      <span class="bar-name">${esc(i.name)}${i.sub ? `<small>${esc(i.sub)}</small>` : ''}</span>
      <span class="bar-track"><i style="--v:${max ? i.v / max : 0}"></i></span>
      <span class="bar-val">${esc(i.vt ?? fmt(i.v))}</span>
    </a></li>`).join('')}</ol>`;
}
// グラフと同じ中身の表（色や形にたよらず読めるように）
export function tableTwin(summary, head, rows) {
  return `<details class="twin"><summary>${esc(summary)}</summary><div class="table-wrap"><table><thead><tr>${head.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map((c, i) => (i ? `<td>${esc(c)}</td>` : `<th scope="row">${esc(c)}</th>`)).join('')}</tr>`).join('')}</tbody></table></div></details>`;
}
export function csv(rows) {
  return '﻿' + rows.map(r => r.map(c => { const s = String(c ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(',')).join('\r\n');
}
