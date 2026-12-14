// 画面の組み立てとルーター。データは最初に1回だけ読みこむ（契約 約6,800件）
import { esc, num, yen, yenParts, yenLong, signed, pct, reiwa, jdate, span, days, sum, median, norm, initTips, hideTip, columns, bars, tableTwin, csv } from './lib.js';
import { icon, sym } from './icons.js';

const app = document.getElementById('app');
const [META, DATA] = await Promise.all(['meta', 'contracts'].map(f => fetch(`data/${f}.json`).then(r => r.json())));
const YEARS = META.years, PARTIAL = META.partial;
const LAST_FULL = Math.max(...YEARS.filter(y => !PARTIAL[y]));
const CATS = META.categories, CAT = Object.fromEntries(CATS.map((c, i) => [c.id, { ...c, no: i + 1 }]));
const PLACES = META.places, PLACE = Object.fromEntries(PLACES.map(p => [p.id, p]));
const SRC = META.sources;
// 資料（区のどのページの資料か）と、契約の決め方
const KINDS = META.kinds, KIND = Object.fromEntries(KINDS.map(k => [k.id, k])), INFO = META.extraInfo;
const HOW = { b: '入札', m: '見積合せ', z: '随意契約' };
const HOW_LEAD = { b: '値段などを競ってもらって、相手を決める', m: '何社かに見積を出してもらい、くらべて決める', z: '入札や見積合せをしないで、区が相手をえらぶ' };
const MONTHS = [4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2, 3];
const DEPT = ['区長部局', '教育委員会'];
const slugOf = c => (c.kind || encodeURIComponent(c.name));
const COMP = DATA.companies.map((c, i) => ({ ...c, i, rows: [] }));
COMP.forEach(c => { c.slug = slugOf(c); });
const COMP_BY_SLUG = new Map(COMP.map(c => [c.slug, c]));
const ROWS = DATA.rows.map(r => {
  const o = { id: r[0], fy: r[1], d: r[2], e: r[3], t: r[4], v: r[5], c: COMP[r[6]], a: r[7], k: r[8], kw: r[9], o: r[10], s: r[11], p: r[12], f: r[13], sr: r[14], src: r[15], how: r[16], pl: r[17] ? r[17].split(',') : [], pp: r[18], x: DATA.extra[r[0]] || {} };
  o._s = norm([o.t, o.v, o.c.name, o.x.place, o.x.outline, o.x.no].filter(Boolean).join(' '));
  // 区が持っている物を売った契約（清掃車両の売却など）。お金は区に入るので、額は sale に移し、区が払う額の合計には入れない
  if (o.f.includes('s')) { o.sale = o.a; o.a = null; }
  o.c.rows.push(o);
  return o;
});
const BY_ID = new Map(ROWS.map(r => [r.id, r]));
// 区が資料を差しかえて、契約のページの番号が変わったもの（前の番号 → いまの番号）。前のリンクからも開けるようにする
const ALIAS = DATA.alias || {};
const SERIES = new Map();
for (const r of ROWS) if (r.sr >= 0) (SERIES.get(r.sr) || SERIES.set(r.sr, []).get(r.sr)).push(r);
const isFirm = c => !c.kind;
const has = r => r.a != null;                 // 契約金額がのっているか（見積合せの単価契約などは、のっていない）
const sold = r => r.sale != null;             // 区が売った契約か（額は合計に入れない）
const SOLD = '区が売った契約';
const late = r => r.src === 'n';              // 公表が令和7年4月からの資料。年度のくらべでは別あつかいにする
const kindIn = (k, y) => KIND[k].byYear[y]?.n > 0;

// ---- 社名の変更・合併（公式の発表で確かめた組だけ。data/company-links.json） ----
const LINKS = DATA.links.map(l => ({ ...l, a: COMP[l.from], b: COMP[l.to] }));
const LINK_KIND = { rename: ['社名の変更', '同じ会社が、名前を変えました'], merge: ['合併・統合', '前の会社は、あとの会社に統合されました'], succeed: ['事業の引きつぎ', '前の会社は別の名前で残り、事業をあとの会社が引きつぎました'] };
const ymd = s => `${+s.slice(0, 4)}年${+s.slice(5, 7)}月${+s.slice(8, 10)}日`;
// a（前の名前）から b（あとの名前）へ、確かめたつながりをたどる（凸版 → TOPPANエッジ → TOPPAN のような2段も）
function linkPath(a, b, seen = new Set()) {
  if (seen.has(a)) return null;
  seen.add(a);
  for (const l of LINKS) {
    if (l.a !== a) continue;
    if (l.b === b) return [l];
    const rest = linkPath(l.b, b, seen);
    if (rest) return [l, ...rest];
  }
  return null;
}
const linkBetween = (ca, cb) => { for (const a of ca) for (const b of cb) { const p = linkPath(a, b); if (p) return p; } return null; };
const linkText = path => path.map(l => `${ymd(l.date)}に「${l.a.name}」→「${l.b.name}」（${LINK_KIND[l.kind][0]}）`).join('、');
// 名前がよく似ているか（表記のちがいの手がかり。法人の種類をのぞいて、1〜2文字ちがい、または片方がもう片方をふくむ）
const coreName = n => n.normalize('NFKC').replace(/株式会社|有限会社|合同会社|一般社団法人|公益社団法人|一般財団法人|公益財団法人|社会福祉法人|特定非営利活動法人|医療法人社団|医療法人/g, '');
function lev(a, b) {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}
const alike = (a, b) => { const x = coreName(a), y = coreName(b); return x.length >= 4 && y.length >= 4 && (x === y || x.includes(y) || y.includes(x) || lev(x, y) <= 2); };

// ---- 年度の切りかえ（URLの先頭。all＝すべての年度） ----
let Y = LAST_FULL;
const ykey = (y = Y) => (y === 'all' ? 'all' : 'r' + (y - 2018));
const U = (p = '', y = Y) => `#/${ykey(y)}/${p}`;
const inY = (rows, y = Y) => (y === 'all' ? rows : rows.filter(r => r.fy === y));
const partNote = y => (PARTIAL[y] ? '途中まで' : '');
const yearName = (y = Y) => (y === 'all' ? `令和${YEARS[0] - 2018}〜${YEARS.at(-1) - 2018}年度` : reiwa(y) + (PARTIAL[y] ? '（途中まで）' : ''));
const missingOf = y => SRC.filter(s => s.missing && (y === 'all' || s.fy === y));
const floorOf = y => Math.min(...(META.floors[y] || [0]));
const md = s => `${+s.slice(5, 7)}月${+s.slice(8, 10)}日`;

// ---- 共通の部品 ----
const big = (v, cls = '') => { const p = yenParts(v); return `<span class="bignum ${cls}"><b>${p.n}</b><small>${p.u}</small></span>`; };
const cnt = (n, u = '件') => `<span class="bignum"><b>${num(n)}</b><small>${u}</small></span>`;
const sec = (en, title, lead = '', id = '') => `<header class="sec-head"${id ? ` id="${id}"` : ''}><p class="sec-en">${esc(en)}</p><h2>${title}</h2>${lead ? `<p class="sec-lead">${lead}</p>` : ''}</header>`;
const ext = (href, text) => `<a href="${href}" target="_blank" rel="noopener">${esc(text)}${sym('ext')}</a>`;
const chip = k => `<em class="chip">${esc(CAT[k].name)}</em>`;
const more = at => `<a class="why" href="${U('about')}?at=${at}">くわしく</a>`;
// 金額の合計。金額がのっていない契約しか無いときは「0円」ではなく「出せない」とする
// 区が売った契約は、区が払う額ではないので合計に入れない。それしか無いときは「0円」でなく、そうと書く
const totalOf = rows => { const p = rows.filter(has), sd = rows.filter(sold); return { v: sum(p), n: p.length, none: rows.length - p.length - sd.length, sold: sd.length, ok: p.length > 0 || !rows.length, onlySold: !p.length && sd.length === rows.length && sd.length > 0 }; };
const bigTotal = rows => { const t = totalOf(rows); return t.ok ? big(t.v) : t.onlySold ? `<span class="bignum na"><b>—</b><small>${SOLD}だけです</small></span>` : '<span class="bignum na"><b>—</b><small>合計は出せません</small></span>'; };
const sumText = rows => { const t = totalOf(rows); return t.ok ? yenLong(t.v) : t.onlySold ? `${SOLD}だけ（区に入る額 ${yenLong(sum(rows, r => r.sale))}）` : '合計は出せません（金額の記載なし）'; };
const sumShort = rows => { const t = totalOf(rows); return t.ok ? yen(t.v) : t.onlySold ? SOLD : '記載なし'; };
const noneNote = rows => { const n = rows.filter(r => !has(r) && !sold(r)).length, sd = rows.filter(sold).length; return [n ? `金額の記載がない${num(n)}件` : '', sd ? `${SOLD}${num(sd)}件` : ''].filter(Boolean).join('と') + (n || sd ? 'はのぞく' : ''); };
const FLAG = {
  u: ['単価契約', '1回・1個あたりの値段を決める契約。のっている金額は、このくらい頼むだろうという見込みの額（発注見込額）で、実際に払った額ではありません。'],
  l: ['長期継続契約', '年度をまたいで続ける契約。のっている金額は、期間ぜんぶの額です。'],
  g: ['概算契約', 'おおよその額で結び、あとで実際の額に直す契約。'],
  d: ['債務負担行為', '次の年度より先の支払いも、あらかじめ約束している契約。'],
  y: ['1年をこえる契約', '契約の期間が1年より長いので、のっている金額は1年ぶんより大きくなります。'],
  x: ['件名が途中まで', `原本の件名の欄は${META.titleLimit}文字までで、これはちょうど${META.titleLimit}文字です。終わりが切れていることがあります。`],
  m: ['目で写した行', '原本のPDFから文字を取り出せなかったので、ページを目で見て写しました。'],
  r: ['文字を復元した行', '原本のPDFから文字をそのまま取り出せなかったので、ほかの月のPDFと同じ字形の番号から復元しました。原本の画像と見くらべて確かめています。'],
  c: ['CSVで補った行', 'PDFの表からはみ出していた、または件名が途中で切れていたので、区が公開しているCSV（オープンデータ）の内容で補いました。'],
  w: ['契約日が年度の外', '契約日が、のっている一覧の年度の外になっています。原本のままにして、一覧の年度の契約として数えています。'],
  s: [SOLD, '区が持っている物（使わなくなった車両など）を、相手に売った契約です。お金は相手から区に入ります。区が払う額ではないので、このサイトの契約金額の合計には入れていません。'],
};
const NO_AMOUNT = '1回・1個あたりの値段を決める契約。この資料には、契約金額（見込みの総額）がのっていません。';
const flagText = (f, r) => (f === 'u' && sold(r) ? '1回・1個あたりの値段を決める契約。のっている額は見込みの額で、実際に区に入った額ではありません。' : f === 'u' && !has(r) ? NO_AMOUNT : FLAG[f][1]);
const FORM = ['u', 'l', 'g', 'd'];
const formOf = r => FORM.filter(f => r.f.includes(f)).map(f => FLAG[f][0]).join('・') || 'ふつうの契約';
const howTag = r => `<em class="tag how how-${r.how}">${HOW[r.how]}</em>`;
const listTags = r => howTag(r) + [...r.f].filter(f => 'ulgs'.includes(f) || (f === 'y' && !r.f.includes('l'))).map(f => `<em class="tag${f === 's' ? ' sold' : ''}">${f === 'y' ? '1年ごえ' : FLAG[f][0]}</em>`).join('');
const srcUrl = (s, p) => `${SRC[s].url}#page=${p}`;
const compLink = (c, y = Y) => `<a href="${U('company/' + c.slug, y)}">${esc(c.name)}</a>`;
const vendorText = r => r.v || '（原本の相手方の欄が空白）';
// その金額が「どれだけの期間の・何の額」か（1年の見込額と、数年ぶんの総額を見分けるため）
const months = r => days(r.d, r.e) / 30.44;
const basis = r => `${span(r.d, r.e)}ぶんの${r.f.includes('u') ? '見込額' : r.f.includes('g') ? '概算額' : '契約額'}`;
const amtCell = r => {
  if (sold(r)) { const p = yenParts(r.sale); return `<b class="sold">${p.n}</b><small>${p.u}</small><small class="basis">区に入る額（合計に入れない）</small>`; }
  if (has(r)) { const p = yenParts(r.a); return `<b>${p.n}</b><small>${p.u}</small><small class="basis${months(r) > 12.5 ? ' long' : ''}">${esc(basis(r))}</small>`; }
  return `<b class="na">金額の記載なし</b>${r.x.win ? `<small class="est">見積額 ${esc(yen(r.x.win))}</small>` : ''}<small class="basis">${esc(span(r.d, r.e))}の単価契約</small>`;
};
const amtText = r => (sold(r) ? `${yenLong(r.sale)}（${SOLD}。区に入る額）` : has(r) ? yenLong(r.a) : r.x.win ? `記載なし（落札した見積額 ${yenLong(r.x.win)}）` : '記載なし（単価契約）');

// さがした言葉に色をつける。norm（全角半角・かな）でそろえた文字と、もとの文字の位置を対応させる
function hl(text, words) {
  if (!words?.length || !text) return esc(text);
  let n = ''; const at = [];
  for (let i = 0; i < text.length; i++) for (const ch of norm(text[i])) { n += ch; at.push(i); }
  const on = new Array(text.length).fill(false);
  for (const w of words) for (let from = 0, i; (i = n.indexOf(w, from)) >= 0; from = i + w.length) for (let j = i; j < i + w.length; j++) on[at[j]] = true;
  let out = '', open = false;
  for (let i = 0; i < text.length; i++) {
    if (on[i] !== open) { out += on[i] ? '<mark>' : '</mark>'; open = on[i]; }
    out += esc(text[i]);
  }
  return out + (open ? '</mark>' : '');
}
const snip = (text, w) => { const i = norm(text).indexOf(w); const a = Math.max(0, i - 14); return (a ? '…' : '') + text.slice(a, i + w.length + 18) + (i + w.length + 18 < text.length ? '…' : ''); };
// 件名にも相手方にも出てこない言葉が、どの項目に一致したか
function hitNote(r, words) {
  const out = [];
  for (const w of words) {
    if (norm(r.t).includes(w) || norm(r.v).includes(w)) continue;
    const f = [['まとめた会社名', r.c.name], [r.src === 'm' ? '履行場所' : '工事箇所', r.x.place], ['概要', r.x.outline], ['契約番号', r.x.no]].find(([, v]) => v && norm(v).includes(w));
    if (f) out.push(`${f[0]}「${hl(snip(f[1], w), [w])}」`);
  }
  return out.length ? `<span class="crow-hit">件名・相手方のほかで一致: ${out.join('、')}</span>` : '';
}
function crow(r, y = Y, words = null) {
  return `<li><a class="crow" href="${U('c/' + r.id, y)}">
    <span class="crow-main"><b>${hl(r.t, words)}</b><span class="crow-v">${hl(vendorText(r), words)}</span>${words?.length ? hitNote(r, words) : ''}</span>
    <span class="crow-meta">${chip(r.k)}${listTags(r)}<time>${jdate(r.d)}</time></span>
    <span class="crow-amt">${amtCell(r)}</span>
  </a></li>`;
}
// 「もっと見る」つきの一覧。表示した件数は履歴に残し、戻ったときに同じところまで出す
const PAGE = 30;
let pagerRows = [], pagerDraw = crow;
function pager(rows, draw = crow) {
  pagerRows = rows; pagerDraw = draw;
  const n = Math.min(rows.length, Math.max(PAGE, history.state?.n || 0));
  return `<ol class="clist" id="pagerList">${rows.slice(0, n).map(r => draw(r)).join('')}</ol>${pagerMore(n)}`;
}
const pagerMore = n => `<p class="more" id="pagerMore">${n < pagerRows.length ? `<button type="button" class="btn" data-more>あと${num(pagerRows.length - n)}件 ― もっと見る</button>` : pagerRows.length > PAGE ? `<span class="muted">${num(pagerRows.length)}件ぜんぶを表示しています</span>` : ''}</p>`;
function showMore() {
  const list = document.getElementById('pagerList'), n = list.children.length, next = pagerRows.slice(n, n + PAGE * 2);
  list.insertAdjacentHTML('beforeend', next.map(r => pagerDraw(r)).join(''));
  document.getElementById('pagerMore').outerHTML = pagerMore(n + next.length);
  history.replaceState({ ...history.state, n: n + next.length }, '');
}
const LATE_FROM = `令和${+KIND.n.from.slice(0, 4) - 2018}年${+KIND.n.from.slice(5, 7)}月`;
const yearNotes = (y = Y) => {
  const out = [], ys = y === 'all' ? YEARS : [y];
  for (const yy of ys) {
    if (PARTIAL[yy]) out.push(`${reiwa(yy)}は年度の途中です。入っているのは、${KINDS.filter(k => kindIn(k.id, yy)).map(k => `${k.short}が${md(k.byYear[yy].to)}まで`).join('、')}に結んだ契約です（その先は、まだ区が公表していません）。`);
    if (yy > YEARS[0] && floorOf(yy) > floorOf(yy - 1)) out.push(`${reiwa(yy)}から、随意契約（物品・委託）でのるのは予定価格${yen(floorOf(yy))}以上の契約になりました（それまでは${yen(floorOf(yy - 1))}以上）。小さい契約の数は、前の年度とそのままくらべられません。`);
  }
  const noLate = ys.filter(yy => !kindIn('n', yy));
  if (noLate.length) out.push(`${y === 'all' ? `${noLate.map(yy => reiwa(yy)).join('・')}には` : 'この年度には'}、入札で決めた工事の資料（工事請負契約締結状況）がありません。区のページにあるのは、${LATE_FROM}の契約からです。`);
  for (const s of missingOf(y)) out.push(`${reiwa(s.fy)}の随意契約（物品・委託）のうち、${s.dept}取扱い分・${s.month}月は、区のページのリンク先が別の月のファイルになっていて、読めていません。`);
  return out.length ? `<aside class="notice"><b>${y === 'all' ? '年度をくらべるときの注意' : 'この年度について'}</b><ul>${out.map(t => `<li>${esc(t)}</li>`).join('')}</ul></aside>` : '';
};
const byComp = rows => {
  const m = new Map();
  for (const r of rows) {
    const e = m.get(r.c) || m.set(r.c, { c: r.c, n: 0, a: 0, p: 0, ln: 0, la: 0, s: 0 }).get(r.c);
    e.n++; e.a += r.a || 0; e.p += has(r); e.s += sold(r);
    if (has(r) && months(r) > 12.5) { e.ln++; e.la += r.a; }   // 1年をこえる契約（期間ぜんぶの額で入っている）
  }
  return [...m.values()].sort((a, b) => b.a - a.a || b.n - a.n);
};
const compSub = x => `${num(x.n)}件${x.ln ? `・うち1年をこえる契約 ${num(x.ln)}件（${yen(x.la)}）` : ''}`;
const compVal = x => (x.p ? yen(x.a) : x.s === x.n ? SOLD : '記載なし');
const byCat = rows => CATS.map(c => { const rs = rows.filter(r => r.k === c.id); return { c: CAT[c.id], n: rs.length, a: sum(rs), rs }; });
// 年度ごとの棒。公表が令和7年4月からの資料（工事請負契約締結状況）の分は、白ぬきで上に積む
const yearCols = (rows, label, hrefOf) => columns(YEARS.map(y => {
  const rs = rows.filter(r => r.fy === y), lt = rs.filter(late);
  return { label: `令和${y - 2018}`, sub: PARTIAL[y] ? partNote(y) : '年度', v: sum(rs.filter(r => !late(r))), v2: sum(lt), hot: y === Y, hatch: !!PARTIAL[y], href: hrefOf?.(y),
    tip: `${yearName(y)}\n${sumText(rs)}\n${num(rs.length)}件${lt.length ? `\nうち ${KIND.n.short} ${yenLong(sum(lt))}・${num(lt.length)}件` : ''}` };
}), { label });
const yearTable = rows => tableTwin('表で見る', ['年度', '契約金額の合計', '件数', `うち ${KIND.n.short}`, '金額の記載がない契約'], YEARS.map(y => {
  const rs = rows.filter(r => r.fy === y), lt = rs.filter(late);
  return [yearName(y), sumText(rs), num(rs.length) + '件', lt.length ? `${yenLong(sum(lt))}・${num(lt.length)}件` : kindIn('n', y) ? '0件' : '資料なし', num(rs.filter(r => !has(r) && !sold(r)).length) + '件'];
}));
const figNotes = rows => (Object.keys(PARTIAL).length ? `<p class="fig-note"><i class="hatch-key"></i>しま模様は、年度の途中までの数字です（${Object.keys(PARTIAL).map(y => reiwa(+y)).join('、')}）。</p>` : '')
  + (rows.some(late) ? `<p class="fig-note"><i class="late-key"></i>白ぬきは「${esc(KIND.n.name)}」（予定価格3,000万円〜1億8,000万円の工事）の分です。この資料は${LATE_FROM}からしか公表されていないので、前の年度とくらべるときは、白ぬきをのぞいて見てください。</p>` : '')
  + (rows.some(r => !has(r) && !sold(r)) ? `<p class="fig-note">契約金額がのっていない単価契約（${num(rows.filter(r => !has(r) && !sold(r)).length)}件）は、件数にだけ入っています。${more('notes')}</p>` : '')
  + (rows.some(sold) ? `<p class="fig-note">${SOLD}（${num(rows.filter(sold).length)}件・区に入る額 ${esc(yen(sum(rows.filter(sold), r => r.sale)))}）は、区が払う額ではないので、金額の合計に入れず、件数にだけ入っています。${more('notes')}</p>` : '');

// のっている契約・のっていない契約の図（決め方ごと）。件数と、押して開く一覧の条件を同じにする
const COVER = [
  ['b', '工事<br>（予定価格3,000万円〜1億8,000万円）', 'h=b', r => r.how === 'b', `${LATE_FROM}から`, '予定価格と落札率つき'],
  ['m', '見積合せ結果', 'r=m', r => r.src === 'm', null, '各社の見積金額つき'],
  ['z', '物品の購入・委託など', 'r=z', r => r.src === 'z', null, ''],
  ['z', '工事', 'h=z&k=koji', r => r.how === 'z' && r.k === 'koji', null, '随意契約にした理由つき'],
];
function coverFig() {
  const box = ([, title, query, test, since, extra]) => {
    const rs = ROWS.filter(test), y0 = Math.min(...rs.map(r => r.fy));
    return `<a class="scope-in" href="${U('find', 'all')}?${query}"><b>${title}</b><small>${since || `令和${y0 - 2018}年度から`}・${num(rs.length)}件${extra ? `。${extra}` : ''}</small></a>`;
  };
  const col = h => COVER.filter(c => c[0] === h).map(box).join('');
  return `<div class="cover" role="group" aria-label="契約の決め方ごとの、このサイトにのっている範囲">
    <section><h3><b>${HOW.b}</b><small>${HOW_LEAD.b}</small></h3>${col('b')}
      <div class="scope-out"><b>そのほかの入札</b><small>物品や委託の入札、3,000万円未満・1億8,000万円以上の工事。区のサイトには一覧がありません（<a href="${U('about')}?at=bid">調べ方</a>）</small></div>
    </section>
    <section><h3><b>${HOW.m}</b><small>${HOW_LEAD.m}</small></h3>${col('m')}</section>
    <section><h3><b>${HOW.z}</b><small>${HOW_LEAD.z}</small></h3>${col('z')}</section>
    <div class="scope-out wide"><b>金額の小さい契約（少額随意契約）</b><small>どの資料にも、のっていません。</small></div>
  </div>`;
}

// ---- ホーム ----
function fieldCards(rows) {
  const list = byCat(rows).filter(x => x.n).sort((a, b) => b.a - a.a), max = Math.max(...list.map(x => x.a), 1);
  return `<ol class="zukan">${list.map((x, i) => `<li><a class="zcard" href="${U('field/' + x.c.id)}">
    <span class="z-no">No.<b>${String(i + 1).padStart(2, '0')}</b></span><span class="z-side" aria-hidden="true">${esc(x.c.en)}</span>
    ${icon(x.c.id)}
    <span class="z-en" aria-hidden="true">${esc(x.c.en)}</span>
    <strong class="z-name">${esc(x.c.name)}</strong>
    <span class="z-lead">${esc(x.c.lead)}</span>
    <span class="z-bar"><i style="--v:${x.a / max}"></i></span>
    <span class="z-num"><b>${esc(sumShort(x.rs))}</b><small>${num(x.n)}件</small></span>
  </a></li>`).join('')}</ol>`;
}
const SIZE_BINS = [[0, 1e6, '100万円未満'], [1e6, 5e6, '100万〜500万円'], [5e6, 1e7, '500万〜1,000万円'], [1e7, 5e7, '1,000万〜5,000万円'], [5e7, 1e8, '5,000万〜1億円'], [1e8, Infinity, '1億円以上']];
const SIZE_KEY = ['s', 'm1', 'm2', 'l1', 'l2', 'xl'];
const byAmount = (a, b) => (b.a ?? -1) - (a.a ?? -1) || (b.x.win || 0) - (a.x.win || 0);
const placeChips = rows => `<ul class="pchips">${PLACES.map(p => [p, rows.filter(r => r.pl.includes(p.id)).length]).filter(x => x[1]).map(([p, n]) => `<li><a href="${U('find')}?p=${p.id}">${esc(p.name)}<small>${num(n)}件</small></a></li>`).join('')}</ul>`;

function pageHome() {
  const rows = inY(ROWS), priced = rows.filter(has), total = sum(rows), firms = byComp(rows).filter(x => isFirm(x.c)), kojin = rows.filter(r => r.c.kind === 'kojin');
  const apr1 = rows.filter(r => r.d.endsWith('-04-01'));
  const top = [...rows].sort(byAmount).slice(0, 8);
  const bins = SIZE_BINS.map(([lo, hi, label], i) => { const rs = priced.filter(r => r.a >= lo && r.a < hi); return { label, n: rs.length, a: sum(rs), key: SIZE_KEY[i] }; });
  const xl = bins.at(-1);
  const deco = ['kyushoku', 'seiso', 'system', 'keibi', 'gomi', 'kenko', 'midori', 'koji'];
  const prevY = Y === 'all' ? LAST_FULL - 1 : Y - 1;
  // 具体的な疑問から入る入口。数字は、その先の一覧の件数
  const n = f => num(rows.filter(f).length);
  const asks = [
    ['kyushoku', '学校の給食は、どの会社が作っている？', `学校の給食の契約 ${n(r => r.k === 'kyushoku' && r.pl.includes('school'))}件`, U('find') + '?k=kyushoku&p=school'],
    ['midori', '何社が見積を出して、いくら差があった？', `各社の見積額がわかる契約 ${n(r => r.src === 'm')}件`, U('find') + '?r=m'],
    ['koji', '入札をしなかった工事、その理由は？', `理由が書かれている工事 ${n(r => r.x.reason)}件`, U('find') + '?r=k'],
    ['chosa', '同じ仕事の契約は、前の年とどう変わった？', YEARS.includes(prevY) ? `${reiwa(prevY)}とくらべる` : '年度でくらべる', U('trend') + '?at=t-same'],
    ['system', '何年もつづく、長い契約は？', `1年をこえる契約 ${n(r => r.f.includes('y'))}件`, U('find') + '?f=y'],
    ['jimu', '社名が変わった会社との契約は？', `公式の発表で確かめた ${num(LINKS.length)}組`, U('trend') + '?at=t-swap'],
  ];
  app.innerHTML = `<div class="page home">
  <section class="hero">
    <div class="hero-deco" aria-hidden="true">${deco.map((d, i) => `<span class="deco d${i + 1}">${icon(d)}</span>`).join('')}</div>
    <p class="hero-eyebrow"><span>世田谷区の契約（随意契約・見積合せ・工事の入札）</span><span>${esc(yearName())}</span></p>
    <h1 class="hero-title"><span>給食、清掃、システム。</span><span>区は、どの会社と</span><span>いくらで契約している？</span></h1>
    <form class="search big" id="heroSearch" role="search">
      ${sym('search')}<label class="sr" for="heroQ">会社名や件名でさがす</label>
      <input id="heroQ" type="search" placeholder="会社名や件名でさがす（例: 小学校 調理、清掃、富士通）" autocomplete="off">
      <button type="submit" class="btn primary">さがす</button>
    </form>
    <ul class="entry">
      <li><a href="#zukan"><small>${esc(String(CATS.length))}の分野から</small><b>見る</b><span class="go">${sym('arrow')}</span></a></li>
      <li><a href="${U('companies')}"><small>${num(firms.length)}の会社・団体から</small><b>さがす</b><span class="go">${sym('arrow')}</span></a></li>
      <li><a href="${U('trend')}"><small>令和${YEARS[0] - 2018}年度からの動きを</small><b>くらべる</b><span class="go">${sym('arrow')}</span></a></li>
    </ul>
  </section>
  ${yearNotes()}

  <section class="block" id="ask">
    ${sec('Questions', 'こんな疑問から、見てみる', '金額の大きい順だけでなく、身近な場所や気になることから入れます。')}
    <div class="near">
      ${icon('gakko')}
      <form id="nearForm">
        <label for="nearQ"><b>近所の学校や公園の契約は？</b><small>施設の名前を入れてください（候補は、件名に3回以上出てくる${num(META.facilities.length)}の施設）。年度は「すべて」でさがします。</small></label>
        <div class="search"><input id="nearQ" type="search" list="nearList" placeholder="例: 烏山中学校、羽根木公園、砧総合支所" autocomplete="off"><button type="submit" class="btn primary">さがす</button></div>
        <datalist id="nearList">${META.facilities.map(([name, c]) => `<option value="${esc(name)}" label="${c}件">`).join('')}</datalist>
      </form>
    </div>
    <ul class="asks">${asks.map(([ic, q, sub, href]) => `<li><a href="${href}">${icon(ic)}<span><b>${esc(q)}</b><small>${esc(sub)}</small></span><span class="go">${sym('arrow')}</span></a></li>`).join('')}</ul>
    <h3 class="h3">場所・対象からさがす<small>分野とは別に、契約にかかわる場所で横断してさがせます（${esc(yearName())}）</small></h3>
    ${placeChips(rows)}
  </section>

  <section class="block">
    ${sec('Numbers', `${esc(yearName())}を数字でみる`)}
    <ul class="tiles">
      <li><p>のっている契約</p>${cnt(rows.length)}<small>${Object.keys(HOW).reverse().map(h => `${HOW[h]} ${num(rows.filter(r => r.how === h).length)}件`).join('／')}（入札は工事の一部だけ）</small></li>
      <li><p>契約金額の合計</p>${bigTotal(rows)}<small>年度をまたぐ契約は、期間ぜんぶの額。${noneNote(rows)}</small></li>
      <li><p>契約の相手</p>${cnt(firms.length, '社・団体')}<small>${kojin.length ? `ほかに、個人との契約が${num(kojin.length)}件（名前は公表されていません）` : ''}</small></li>
      <li><p>まんなかの金額</p>${big(median(priced.map(r => r.a)))}<small>契約を金額の順にならべたとき、ちょうど真ん中にくる額</small></li>
      <li class="accent"><p>4月1日に結んだ契約</p><span class="bignum"><b>${(apr1.length / Math.max(rows.length, 1) * 100).toFixed(0)}</b><small>%</small></span><small>${num(apr1.length)}件。そのうち${num(apr1.filter(r => r.e.endsWith('-03-31') && +r.e.slice(0, 4) === r.fy + 1).length)}件は、翌年3月31日までの1年ぶんの契約です</small></li>
    </ul>
  </section>

  <section class="block" id="zukan">
    ${sec('Guidebook', `イラストでみる ${CATS.length}の分野`, '契約の件名に入っている言葉で、機械的に分野へ分けました（工事だけは、区が工事として公表している契約）。金額の大きい順にならべています。')}
    ${fieldCards(rows)}
  </section>

  <section class="block two">
    <div>
      ${sec('Ranking', '契約金額の大きい相手', `${esc(yearName())}に結んだ契約の合計です。1年の見込額と、何年かぶんの総額がまざっているので、内わけを下に出しています。`)}
      ${bars(firms.slice(0, 10).map((x, i) => ({ no: i + 1, name: x.c.name, sub: compSub(x), v: x.a, vt: compVal(x), href: U('company/' + x.c.slug), tip: `${x.c.name}\n${yenLong(x.a)}\n${compSub(x)}` })))}
      <p class="more"><a class="btn" href="${U('companies')}">${num(firms.length)}の会社・団体をぜんぶ見る ${sym('arrow')}</a></p>
    </div>
    <div>
      ${sec('Top contracts', '金額の大きい契約', '金額の下に、それが何の期間の額かを出しています。')}
      <ol class="clist compact">${top.map(r => crow(r)).join('')}</ol>
      <p class="more"><a class="btn" href="${U('find')}">${num(rows.length)}件をぜんぶ見る ${sym('arrow')}</a></p>
    </div>
  </section>

  <section class="block two">
    <div>
      ${sec('Calendar', '契約は、いつ結ばれる？', `月ごとの件数です。${apr1.length ? `4月がとびぬけて多く、そのうち${num(apr1.length)}件は4月1日の契約です。` : ''}`)}
      ${columns(MONTHS.map(m => { const rs = rows.filter(r => +r.d.slice(5, 7) === m); return { label: m + '月', v: rs.length, tip: `${m}月に結んだ契約\n${num(rs.length)}件\n${sumText(rs)}` }; }), { fmt: v => num(v) + '件', label: '月ごとの契約の件数' })}
      ${tableTwin('表で見る', ['月', '件数', '契約金額の合計'], MONTHS.map(m => { const rs = rows.filter(r => +r.d.slice(5, 7) === m); return [m + '月', num(rs.length) + '件', sumText(rs)]; }))}
    </div>
    <div>
      ${sec('Size', '1件は、どのくらいの大きさ？', xl.n ? `1億円以上の契約は${num(xl.n)}件（金額がのっている契約の${pct(xl.n, priced.length)}）ですが、金額では全体の${pct(xl.a, total, 0)}をしめます。` : '')}
      ${columns(bins.map(b => ({ label: b.label.replace('円', ''), v: b.n, href: U('find') + '?z=' + b.key, tip: `${b.label}\n${num(b.n)}件（件数の${pct(b.n, priced.length)}）\n${yenLong(b.a)}（金額の${pct(b.a, total)}）` })), { fmt: v => num(v) + '件', label: '契約金額の大きさごとの件数' })}
      ${tableTwin('表で見る', ['契約金額', '件数', '件数の割合', '金額の合計', '金額の割合'], bins.map(b => [b.label, num(b.n) + '件', pct(b.n, priced.length), yenLong(b.a), pct(b.a, total)]))}
    </div>
  </section>

  <section class="block">
    ${sec('Scope', 'のっている契約、のっていない契約', '区の契約のぜんぶではありません。契約の決め方ごとに、区が一覧を公表しているもの（色つき）だけが入っています。件数は年度「すべて」の数で、押すと同じ条件の一覧がひらきます。')}
    ${coverFig()}
    <p class="more"><a class="btn" href="${U('about')}">くわしい説明と、データの作り方 ${sym('arrow')}</a></p>
  </section>
  </div>`;
  document.getElementById('heroSearch').addEventListener('submit', e => { e.preventDefault(); location.hash = U('find') + '?q=' + encodeURIComponent(document.getElementById('heroQ').value.trim()); });
  document.getElementById('nearForm').addEventListener('submit', e => { e.preventDefault(); const v = document.getElementById('nearQ').value.trim(); if (v) location.hash = U('find', 'all') + '?q=' + encodeURIComponent(v); });
}

// ---- 分野 ----
const KOJI_WHY = '区が工事の契約として公表している資料にのっている契約です（「随意契約締結状況（工事請負契約）」「工事請負契約締結状況」のぜんぶと、「見積合せ結果」のうち契約番号が土木・建築・設備・造園のもの）。件名の言葉では分けていません。';
function pageFields() {
  const rows = inY(ROWS);
  const list = byCat(rows).sort((a, b) => b.a - a.a), total = sum(rows);
  app.innerHTML = `<div class="page">
    ${sec('Guidebook', `イラストでみる ${CATS.length}の分野`, `${esc(yearName())}の契約を、件名に入っている言葉で分野に分けました。金額の大きい順です。`)}
    ${yearNotes()}
    ${fieldCards(rows)}
    ${tableTwin('表で見る', ['分野', '件数', '契約金額の合計', '金額の割合'], list.map(x => [x.c.name, num(x.n) + '件', sumText(x.rs), pct(x.a, total)]))}
    <section class="block">
      <h3 class="h3">場所・対象からさがす<small>1つの契約は1つの分野にだけ入るので、学校や図書館のように場所で横断してさがすときは、こちらを使ってください</small></h3>
      ${placeChips(rows)}
    </section>
    <aside class="notice plain"><b>分け方について</b><p>${esc(META.catNote)} ${more('method')}</p><p>1つの契約は1つの分野にだけ入ります。たとえば「小学校の給食調理」は「給食」に、「図書館の清掃」は「清掃」に、「小学校の改修工事」は「工事」に入り、「学校・学び」には入りません。「場所・対象」の札は分野とは別で、1つの契約にいくつも付きます。</p></aside>
  </div>`;
}

function pageField(id) {
  const c = CAT[id];
  if (!c) return pageNotFound();
  const all = ROWS.filter(r => r.k === id), rows = inY(all), yr = inY(ROWS), total = sum(rows), lt = rows.filter(late);
  const comps = byComp(rows), firms = comps.filter(x => isFirm(x.c));
  const words = new Map();
  for (const r of rows) words.set(r.kw, (words.get(r.kw) || 0) + 1);
  const hows = Object.keys(HOW).map(h => [h, rows.filter(r => r.how === h).length]).filter(x => x[1]);
  const sorted = [...rows].sort(byAmount);
  app.innerHTML = `<div class="page">
    <nav class="crumb"><a href="${U('')}">ホーム</a><a href="${U('fields')}">分野</a><span>${esc(c.name)}</span></nav>
    <header class="fhead">
      <div class="fhead-pict">${icon(id)}</div>
      <div><p class="fhead-en">${esc(c.en)}</p><h1>${esc(c.name)}</h1><p class="lead">${esc(c.lead)}</p></div>
    </header>
    ${yearNotes()}
    <ul class="tiles three">
      <li><p>${esc(yearName())}の契約</p>${cnt(rows.length)}<small>${hows.map(([h, n]) => `${HOW[h]} ${num(n)}件`).join('／') || 'この年度の契約はありません'}</small></li>
      <li><p>契約金額の合計</p>${bigTotal(rows)}<small>${lt.length ? `<b class="split">年度をくらべられる資料 ${esc(yen(sum(rows.filter(r => !late(r)))))} ＋ ${LATE_FROM}からの資料（入札の工事など） ${esc(yen(sum(lt)))}</b>${noneNote(rows)}` : `ぜんぶの契約金額の${pct(total, sum(yr))}${noneNote(rows) ? `。${noneNote(rows)}` : ''}`}</small></li>
      <li><p>契約の相手</p>${cnt(firms.length, '社・団体')}<small>${firms[0] ? `いちばん大きいのは ${esc(firms[0].c.name)}` : ''}</small></li>
    </ul>
    <section class="block two">
      <div>
        ${sec('By year', '年度ごとの契約金額')}
        ${yearCols(all, `${c.name}の年度ごとの契約金額`, y => U('field/' + id, y))}
        ${figNotes(all)}${yearTable(all)}
      </div>
      <div>
        ${sec('Companies', 'この分野の契約の相手', `${esc(yearName())}の合計が大きい順です。`)}
        ${firms.length ? bars(firms.slice(0, 10).map((x, i) => ({ no: i + 1, name: x.c.name, sub: compSub(x), v: x.a, vt: compVal(x), href: U('find') + `?k=${id}&c=${x.c.slug}`, tip: `${x.c.name}\n${yenLong(x.a)}\n${compSub(x)}` }))) : '<p class="empty">この年度の契約はありません。</p>'}
      </div>
    </section>
    <section class="block">
      ${sec('Contracts', `「${esc(c.name)}」の契約`, `${esc(yearName())}の${num(rows.length)}件を、金額の大きい順にならべています。`)}
      <p class="more left"><a class="btn" href="${U('find')}?k=${id}">ならべかえ・しぼりこみをする ${sym('arrow')}</a></p>
      ${rows.length ? pager(sorted) : '<p class="empty">この年度の契約はありません。</p>'}
    </section>
    ${c.bySource ? `<aside class="notice plain"><b>この分野に入れた理由</b><p>${esc(KOJI_WHY)} ${more('method')}</p></aside>`
    : c.words.length ? `<aside class="notice plain"><b>この分野に入れた理由</b><p>件名に次の言葉が入っている契約を、この分野に入れました（先に、もっと上の分野の言葉に当たった契約と、工事の契約はのぞきます）。数字は、${esc(yearName())}でその言葉に当たった件数です。${more('method')}</p>
      <ul class="words">${[...words].sort((a, b) => b[1] - a[1]).map(([w, n]) => `<li>${esc(w)}<small>${num(n)}</small></li>`).join('')}</ul></aside>` : `<aside class="notice plain"><b>この分野について</b><p>${esc(c.lead)}。件名に、ほかの分野の言葉がどれも入っていなかった契約です。</p></aside>`}
  </div>`;
}

// ---- 会社 ----
function compRow(x, max) {
  return `<li><a class="bar-row" href="${U('company/' + x.c.slug)}" data-tip="${esc(`${x.c.name}\n${x.p ? yenLong(x.a) : '契約金額の記載なし'}\n${compSub(x)}`)}">
    <span class="bar-name">${esc(x.c.name)}<small>${compSub(x)}${x.c.as.length > 1 ? `・原本の書き方 ${x.c.as.length}通り` : ''}</small></span>
    <span class="bar-track"><i style="--v:${x.a / max}"></i></span><span class="bar-val">${esc(compVal(x))}</span></a></li>`;
}
function pageCompanies(q) {
  const all = byComp(inY(ROWS));
  const kojin = all.find(x => x.c.kind === 'kojin');
  app.innerHTML = `<div class="page">
    ${sec('Companies', '契約の相手をさがす', `${esc(yearName())}に区と契約した会社・団体です。支店や部署の名前は、同じ会社にまとめています（${more('method')}）。`)}
    ${yearNotes()}
    <form class="filters" id="compForm" role="search">
      <div class="search">${sym('search')}<label class="sr" for="compQ">会社名でさがす</label><input id="compQ" type="search" name="q" value="${esc(q.get('q') || '')}" placeholder="会社・団体の名前（例: サービス公社、医師会）" autocomplete="off"></div>
      <label>ならび順<select name="s"><option value="a">金額の大きい順</option><option value="n"${q.get('s') === 'n' ? ' selected' : ''}>件数の多い順</option><option value="k"${q.get('s') === 'k' ? ' selected' : ''}>名前の順</option></select></label>
    </form>
    <p class="result-head" id="compHead"></p>
    <ol class="bars wide" id="compList"></ol>
    <p class="more" id="compMore"></p>
    ${kojin ? `<aside class="notice plain"><b>個人との契約</b><p>相手が個人の契約は、区の資料でも名前が「（個人）」とだけ書かれています。${esc(yearName())}は${num(kojin.n)}件・${esc(yenLong(kojin.a))}です。何人ぶんかは分かりません。<a href="${U('company/kojin')}">個人との契約を見る</a></p></aside>` : ''}
  </div>`;
  const form = document.getElementById('compForm');
  let shown = Math.max(50, history.state?.n || 0);
  const draw = () => {
    const f = new FormData(form), text = norm(f.get('q')), s = f.get('s');
    let list = all.filter(x => isFirm(x.c) && (!text || norm(x.c.name + ' ' + x.c.as.join(' ')).includes(text)));
    list.sort(s === 'n' ? (a, b) => b.n - a.n || b.a - a.a : s === 'k' ? (a, b) => a.c.name.localeCompare(b.c.name, 'ja') : (a, b) => b.a - a.a || b.n - a.n);
    const max = Math.max(...list.map(x => x.a), 1);
    document.getElementById('compHead').textContent = `${num(list.length)}の会社・団体`;
    document.getElementById('compList').innerHTML = list.slice(0, shown).map(x => compRow(x, max)).join('') || '<li class="empty">当てはまる会社が見つかりませんでした。</li>';
    document.getElementById('compMore').innerHTML = shown < list.length ? `<button type="button" class="btn" id="compMoreBtn">あと${num(list.length - shown)} ― もっと見る</button>` : '';
    document.getElementById('compMoreBtn')?.addEventListener('click', () => { shown += 100; history.replaceState({ ...history.state, n: shown }, ''); draw(); });
    const p = new URLSearchParams([...f].filter(([k, v]) => v && !(k === 's' && v === 'a')));
    history.replaceState(history.state, '', U('companies') + (p.size ? '?' + p : ''));
    drawYearSwitch();   // 年度を切りかえても、いまの条件を持っていく
  };
  form.addEventListener('input', () => { shown = 50; draw(); });
  form.addEventListener('submit', e => e.preventDefault());
  draw();
}

function pageCompany(slug) {
  const c = COMP_BY_SLUG.get(slug);
  if (!c) return pageNotFound();
  const all = c.rows, rows = inY(all);
  const cats = byCat(rows).filter(x => x.n).sort((a, b) => b.a - a.a || b.n - a.n);
  const yearsIn = YEARS.filter(y => all.some(r => r.fy === y));
  const sorted = [...rows].sort(byAmount);
  const hows = Object.keys(HOW).map(h => [h, rows.filter(r => r.how === h).length]).filter(x => x[1]);
  // 見積合せに参加した回数（落札したかどうかにかかわらず）
  const joined = inY(ROWS).filter(r => r.x.bids?.some(b => b[2] === c.i)), wonN = joined.filter(r => r.c === c).length;
  // 原本での書き方ごとの件数（どの名前を、この会社にまとめたか）
  const spell = new Map();
  for (const r of all) { const e = spell.get(r.v) || spell.set(r.v, []).get(r.v); e.push(r); }
  const spells = [...spell].sort((a, b) => b[1].length - a[1].length);
  const rel = LINKS.filter(l => l.a === c || l.b === c);
  app.innerHTML = `<div class="page">
    <nav class="crumb"><a href="${U('')}">ホーム</a><a href="${U('companies')}">会社</a><span>${esc(c.name)}</span></nav>
    <header class="chead"><p class="fhead-en">Company</p><h1>${esc(c.name)}</h1>
      <p class="lead">${c.kind === 'kojin' ? '区は、個人の相手の名前を公表していません。ここには、いろいろな個人との契約がまとめて入っています。' : c.kind === 'blank' ? '原本の「契約相手方」の欄に、何も書かれていない契約です。' : `令和${YEARS[0] - 2018}年度から令和${YEARS.at(-1) - 2018}年度の資料のうち、${yearsIn.map(y => '令和' + (y - 2018)).join('・')}年度に契約があります。`}</p></header>
    ${rel.length ? `<aside class="notice rel"><b>社名の変更・合併</b><ul>${rel.map(l => { const other = l.a === c ? l.b : l.a;
      return `<li>${esc(ymd(l.date))}、${l.a === c ? `この会社は「${compLink(other)}」${l.kind === 'rename' ? 'に社名を変えました' : l.kind === 'merge' ? 'に統合されました' : 'に事業を引きつぎました'}` : `「${compLink(other)}」${l.kind === 'rename' ? 'から社名を変えました' : l.kind === 'merge' ? 'を統合しました' : 'から事業を引きつぎました'}`}（${LINK_KIND[l.kind][0]}）。<small>${esc(l.by)} ${ext(l.source, '公式の発表')}</small></li>`; }).join('')}</ul>
      <p>このサイトでは、名前ごとに別のページにしています（合計も別です）。前後の名前のページを合わせて見てください。${more('method')}</p></aside>` : ''}
    ${yearNotes()}
    <ul class="tiles three">
      <li><p>${esc(yearName())}の契約</p>${cnt(rows.length)}<small>${rows.length ? `${hows.map(([h, n]) => `${HOW[h]} ${num(n)}件`).join('／')}。いちばん多い分野は「${esc(cats[0].c.name)}」` : 'この年度の契約はありません'}</small></li>
      <li><p>契約金額の合計</p>${bigTotal(rows)}<small>年度をまたぐ契約は、期間ぜんぶの額${noneNote(rows) ? `。${noneNote(rows)}` : ''}</small></li>
      <li><p>${num(YEARS.length)}年度ぶんの合計</p>${bigTotal(all)}<small>${num(all.length)}件</small></li>
    </ul>
    ${!c.kind ? `<section class="block" id="names">
      ${sec('Names', 'この会社としてまとめた、原本での書き方', `区の資料には、支店や部署の名前まで書かれています。全角・半角をそろえ、支店・部署の名前を切りはなして、「${esc(c.name)}」と同じになった書き方を1つの会社として数えています。欄の幅をこえる名前は、原本でも途中で切れています。${more('method')}`)}
      <div class="table-wrap"><table class="spell"><thead><tr><th>原本の書き方</th><th class="r">件数</th><th class="r">契約金額</th><th>年度</th></tr></thead><tbody>
      ${spells.map(([v, rs]) => `<tr><th scope="row">${esc(v)}</th><td class="r">${num(rs.length)}件</td><td class="r">${esc(sumText(rs))}</td><td>${[...new Set(rs.map(r => '令和' + (r.fy - 2018)))].join('・')}</td></tr>`).join('')}
      </tbody></table></div>
    </section>` : ''}
    <section class="block two">
      <div>
        ${sec('By year', '年度ごとの契約金額')}
        ${all.some(has) ? yearCols(all, `${c.name}の年度ごとの契約金額`, y => U('company/' + slug, y)) : `<p class="empty">${all.every(sold) ? `${SOLD}だけなので、区が払う額のグラフはありません。` : '契約金額がのっていない契約だけなので、グラフはありません。'}</p>`}
        ${figNotes(all)}${yearTable(all)}
      </div>
      <div>
        ${sec('Fields', 'どの分野の契約？', `${esc(yearName())}の内わけです。`)}
        ${cats.length ? bars(cats.map(x => ({ name: x.c.name, sub: `${num(x.n)}件`, v: x.a, vt: sumShort(x.rs), href: U('find') + `?k=${x.c.id}&c=${slug}`, tip: `${x.c.name}\n${sumText(x.rs)}\n${num(x.n)}件` }))) : '<p class="empty">この年度の契約はありません。</p>'}
        ${joined.length ? `<p class="fig-note">${esc(yearName())}の見積合せには${num(joined.length)}回参加し（辞退・不参をふくむ）、そのうち${num(wonN)}回で契約の相手になっています。</p>` : ''}
      </div>
    </section>
    <section class="block">
      ${sec('Contracts', `${esc(yearName())}の契約`, `${num(rows.length)}件を、金額の大きい順にならべています。`)}
      <p class="more left"><a class="btn" href="${U('find')}?c=${slug}">ならべかえ・しぼりこみをする ${sym('arrow')}</a></p>
      ${rows.length ? pager(sorted) : '<p class="empty">この年度の契約はありません。上の年度の切りかえで、ほかの年度を見られます。</p>'}
    </section>
  </div>`;
}

// ---- さがす ----
const SORTS = { 'a': ['金額の大きい順', byAmount], 'a-': ['金額の小さい順', (a, b) => (a.a ?? Infinity) - (b.a ?? Infinity)], 'd-': ['契約日の新しい順', (a, b) => b.d.localeCompare(a.d) || byAmount(a, b)], 'd': ['契約日の古い順', (a, b) => a.d.localeCompare(b.d) || byAmount(a, b)] };
// しぼりこみの条件。[URLの名前, 画面の名前, えらべる値]
const FILTERS = [
  ['k', '分野', () => CATS.map(c => [c.id, c.name])],
  ['p', '場所・対象', () => PLACES.map(p => [p.id, p.name])],
  ['h', '決め方', () => Object.entries(HOW)],
  ['r', '資料', () => KINDS.map(k => [k.id, k.short])],
  ['z', '金額', () => [...SIZE_BINS.map((b, i) => [SIZE_KEY[i], b[2]]), ['na', '金額の記載なし']]],
  ['f', '契約のかたち', () => ['u', 'l', 'g', 'y', 's'].map(f => [f, FLAG[f][0]])],
  ['o', '担当', () => DEPT.map((d, i) => [String(i), d])],
];
function matcher(st, comp) {
  const words = norm(st.q || '').split(/\s+/).filter(Boolean), z = SIZE_KEY.indexOf(st.z);
  return r => (!comp || r.c === comp) && (!st.k || r.k === st.k) && (!st.p || r.pl.includes(st.p)) && (!st.h || r.how === st.h) && (!st.r || r.src === st.r)
    && (!st.o || r.o === +st.o) && (!st.f || r.f.includes(st.f)) && (!st.z || (st.z === 'na' ? !has(r) && !sold(r) : has(r) && z >= 0 && r.a >= SIZE_BINS[z][0] && r.a < SIZE_BINS[z][1]))
    && words.every(w => r._s.includes(w));
}
function pageFind(q) {
  let comp = q.get('c') ? COMP_BY_SLUG.get(q.get('c')) || COMP_BY_SLUG.get(encodeURIComponent(q.get('c'))) : null;
  const opt = (v, label, cur) => `<option value="${v}"${cur === v ? ' selected' : ''}>${esc(label)}</option>`;
  app.innerHTML = `<div class="page">
    ${sec('Search', '契約をさがす', `${esc(yearName())}の契約から、件名や相手の名前でさがせます。年度を切りかえても、条件はそのまま残ります。`)}
    <form class="filters" id="findForm" role="search">
      <div class="search">${sym('search')}<label class="sr" for="findQ">件名・会社名</label><input id="findQ" type="search" name="q" value="${esc(q.get('q') || '')}" placeholder="件名・会社名（空白で区切ると、ぜんぶを含むもの）" autocomplete="off"></div>
      ${FILTERS.map(([key, label, opts]) => `<label>${label}<select name="${key}">${opt('', 'すべて', q.get(key) || '')}${opts().map(([v, l]) => opt(v, l, q.get(key))).join('')}</select></label>`).join('')}
      <label>ならび順<select name="s">${Object.entries(SORTS).map(([k, v]) => opt(k, v[0], q.get('s') || 'a')).join('')}</select></label>
    </form>
    <div class="active" id="findActive"></div>
    <div class="result-head"><p id="findHead" aria-live="polite"></p><button type="button" class="btn small" id="csvBtn">${sym('down')}この一覧をCSVで保存</button></div>
    <div id="findList"></div>
  </div>`;
  const form = document.getElementById('findForm');
  let current = [];
  const state = () => Object.fromEntries(new FormData(form));
  const labelOf = (key, v) => (key === 'q' ? `言葉「${v}」` : key === 'c' ? `相手「${comp.name}」` : `${FILTERS.find(f => f[0] === key)[1]}「${FILTERS.find(f => f[0] === key)[2]().find(o => o[0] === v)?.[1] || v}」`);
  const draw = (keep) => {
    const st = state(), words = norm(st.q || '').split(/\s+/).filter(Boolean), base = inY(ROWS);
    current = base.filter(matcher(st, comp));
    current.sort(SORTS[st.s]?.[1] || SORTS.a[1]);
    if (!keep) history.replaceState({ ...history.state, n: 0 }, '');
    // いま効いている条件。1つずつはずせる
    const act = [...Object.entries(st).filter(([k, v]) => v && k !== 's'), ...(comp ? [['c', comp.slug]] : [])];
    document.getElementById('findActive').innerHTML = act.length ? `<span>いまの条件:</span>${act.map(([k, v]) => `<button type="button" class="fchip" data-clear="${k}" aria-label="${esc(labelOf(k, v))} をはずす">${esc(labelOf(k, v))}<i aria-hidden="true">×</i></button>`).join('')}${act.length > 1 ? '<button type="button" class="fchip all" data-clear="*">条件をぜんぶはずす</button>' : ''}` : '';
    const p = new URLSearchParams([...Object.entries(st).filter(([key, v]) => v && !(key === 's' && v === 'a')), ...(comp ? [['c', comp.kind || comp.name]] : [])]);
    const t = totalOf(current);
    const leave = [t.none ? `金額の記載がない${num(t.none)}件` : '', t.sold ? `${SOLD}${num(t.sold)}件` : ''].filter(Boolean).join('と');
    document.getElementById('findHead').innerHTML = `<b>${num(current.length)}</b>件　${!current.length ? '' : t.ok ? `合計 <b>${esc(yenLong(t.v))}</b>${leave ? `<small>（${leave}をのぞく）</small>` : ''}` : t.onlySold ? `どれも${SOLD}です<small>（区に入る額 ${esc(yenLong(sum(current, r => r.sale)))}。区が払う額の合計には入れていません）</small>` : `合計は出せません<small>（どれも契約金額の記載がない契約のため。0円ではありません）</small>`}`;
    if (current.length) document.getElementById('findList').innerHTML = pager(current, r => crow(r, Y, words));
    else {
      // 0件のとき: 条件を1つはずすと何件になるかを出す
      const tries = act.map(([k, v]) => { const s2 = { ...st, [k]: '' }; return [k, v, base.filter(matcher(s2, k === 'c' ? null : comp)).length]; }).filter(x => x[2]);
      const other = Y !== 'all' ? ROWS.filter(matcher(st, comp)).length : 0;
      document.getElementById('findList').innerHTML = `<div class="empty-box"><p><b>当てはまる契約が見つかりませんでした。</b>条件の組み合わせがせますぎるようです。</p>
        ${tries.length ? `<ul>${tries.map(([k, v, n]) => `<li><button type="button" class="btn small" data-clear="${k}">${esc(labelOf(k, v))} をはずす</button> → ${num(n)}件</li>`).join('')}</ul>` : ''}
        ${other ? `<p><a class="btn small" href="${U('find', 'all')}?${p}">年度を「すべて」にする</a> → ${num(other)}件</p>` : ''}
        ${act.length > 1 ? '<p><button type="button" class="btn small" data-clear="*">条件をぜんぶはずす</button></p>' : ''}</div>`;
    }
    history.replaceState(history.state, '', U('find') + (p.size ? '?' + p : ''));
    drawYearSwitch();   // 年度を切りかえても、いまの条件を持っていく
  };
  let t;
  form.addEventListener('input', () => { clearTimeout(t); t = setTimeout(draw, 120); });
  form.addEventListener('submit', e => { e.preventDefault(); draw(); });
  app.querySelector('.page').addEventListener('click', e => {
    const b = e.target.closest('[data-clear]');
    if (!b) return;
    const k = b.dataset.clear;
    for (const el of form.elements) if (el.name && el.name !== 's' && (k === '*' || el.name === k)) el.value = '';
    if (k === '*' || k === 'c') comp = null;
    draw();
    document.getElementById('findQ').focus();
  });
  document.getElementById('csvBtn').addEventListener('click', () => {
    const head = ['年度', '契約日', '工（納）期', '件名', '契約相手方', '契約金額（円）', '区が売った額（円。合計に入れていない）', '決め方', '分野（このサイトの分類）', '場所・対象（このサイトの札）', '担当', '予定価格（円）', '落札率（%）', '落札した見積額（円）', '資料', '原本PDF', 'PDFのページ', '紙面の頁'];
    const body = current.map(r => [reiwa(r.fy), r.d, r.e, r.t, r.v, r.a ?? '', r.sale ?? '', r.x.method || HOW[r.how], CAT[r.k].name, r.pl.map(p => PLACE[p].name).join('／'), DEPT[r.o], r.x.planned ?? '', r.x.rate ?? '', r.x.win ?? '', KIND[r.src].name, SRC[r.s].url, r.p, r.pp ?? '']);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv([head, ...body])], { type: 'text/csv' }));
    a.download = `setagaya-keiyaku-${ykey()}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  });
  draw(true);
}

// ---- 契約1件 ----
function seriesOf(r) { return r.sr >= 0 ? SERIES.get(r.sr) : [r]; }
// 見積合せ: 各社の見積金額をくらべる図。金額は、その会社が最後に出した見積（やり直しがあったときは最後の回）
function bidsFig(r) {
  const bids = (r.x.bids || []).map(([name, rounds, ci]) => {
    const priced = rounds.filter(c => c[1] != null);
    return { name, ci, rounds, a: priced.length ? priced.at(-1)[1] : null, won: rounds.some(c => c[2].startsWith('落札')), st: rounds.at(-1)[2] };
  });
  const withA = bids.filter(b => b.a != null).sort((a, b) => a.a - b.a), none = bids.filter(b => b.a == null);
  const max = Math.max(...withA.map(b => b.a), 1), nRounds = Math.max(...bids.map(b => b.rounds.length), 1);
  const nameOf = b => (b.ci >= 0 && !COMP[b.ci].kind ? compLink(COMP[b.ci], r.fy) : esc(b.name));
  const [taxAll, taxSame] = INFO.tax;
  return `<ol class="bids" aria-label="各社の見積金額">${withA.map((b, i) => `<li class="${b.won ? 'won' : ''}" data-tip="${esc(`${b.name}\n${num(b.a)}円${b.won ? '\n落札' : b.st ? '\n' + b.st : ''}`)}">
      <span class="bid-no">${i + 1}</span><span class="bid-name">${nameOf(b)}${b.won ? '<em class="tag won">落札</em>' : b.st ? `<em class="tag">${esc(b.st)}</em>` : ''}</span>
      <span class="bar-track"><i style="--v:${b.a / max}"></i></span><span class="bar-val">${esc(yen(b.a))}</span></li>`).join('')}</ol>
    ${none.length ? `<p class="fig-note">見積金額がのっていない会社: ${none.map(b => `${nameOf(b)}（${esc(b.st || '記載なし')}）`).join('、')}</p>` : ''}
    ${tableTwin('表で見る', ['会社', ...Array.from({ length: nRounds }, (_, i) => `第${i + 1}回`)], bids.map(b => [b.name, ...Array.from({ length: nRounds }, (_, i) => { const c = b.rounds[i]; return !c ? '' : [c[0] != null ? `${c[0]}位` : '', c[1] != null ? `${num(c[1])}円` : '', c[2]].filter(Boolean).join(' '); })]))}
    <p class="fig-note">原本の「入札金額」の欄の額です。単価契約では、見込みの数量をかけた合計で、実際に払う額ではありません。消費税をふくまない額とみられます（契約金額と落札額の両方がのっている${num(taxAll)}件のうち、${num(taxSame)}件で契約金額が落札額のちょうど1.1倍）。${nRounds > 1 ? '見積をやり直した回があり、図は各社の最後の見積です。' : ''}辞退は見積を出さなかった会社、不参は参加しなかった会社、無効は見積が無効とされた会社です。</p>`;
}
// 原本のどこにあるか。PDFのページと、紙面に印刷された頁はちがうことがある
const whereText = r => `PDFの${r.p}ページ${r.pp && r.pp !== r.p ? `（紙面の右上の表示は「${r.pp}頁」）` : ''}`;
const TEL = { n: '03-5432-2145' };
// 資料に書かれていないことを確かめる方法。区に伝える情報もまとめる
function askBox(r) {
  const kind = KIND[r.src], x = r.x;
  const tell = [`資料: 世田谷区「${kind.name}」（${SRC[r.s].name}、${whereText(r)}）`, x.no ? `契約番号: ${x.no}` : '', `契約日: ${jdate(r.d)}`, `件名: ${r.t}`, `契約相手方: ${vendorText(r)}`, sold(r) ? `契約金額（区が売った額）: ${num(r.sale)}円` : `契約金額: ${has(r) ? num(r.a) + '円' : '記載なし（単価契約）'}`].filter(Boolean).join('\n');
  const missing = [r.src === 'z' ? '随意契約にした理由' : '', '仕様（頼んだ仕事の中身や数量）', '金額の内わけ', !has(r) && !sold(r) ? '単価と、見込みの数量' : '', sold(r) ? '実際に区に入った額' : '実際に払った額'].filter(Boolean);
  return `<section class="ask-box" id="askbox">
    <h2>もっとくわしく知りたいとき</h2>
    <p>区のこの資料には、${missing.join('、')}は書かれていません。次の方法で確かめられます。</p>
    <ol>
      <li><b>区に問い合わせる</b>この資料の問い合わせ先は、財務部 経理課 契約係（電話 ${TEL[r.src] || '03-5432-2145〜2152'}、ファクシミリ 03-5432-3046）です。${ext(kind.url, `区の「${kind.name}」のページ`)}</li>
      <li><b>契約書や仕様書の開示を請求する</b>区の情報公開制度では、だれでも行政情報の開示を請求できます（請求は無料、写しは実費）。契約書、仕様書、見積書${r.how === 'z' ? '、随意契約の理由を書いた文書' : ''}などを指定します。窓口は総務部 区政情報課 区政情報係（電話 03-5432-2097）。${ext('https://www.city.setagaya.lg.jp/02252/online_tetsuzuki/6108.html', '区の「情報公開制度」のページ')}</li>
      ${r.how !== 'z' || r.src === 'm' ? `<li><b>入札・見積の公告や経過をさがす</b>東京都内の自治体が共同で使う電子調達サービスで、案件の公告や経過調書を1件ずつ見られます。<a href="${U('about')}?at=bid">調べ方</a></li>` : ''}
      <li><b>予算・決算で、事業ぜんたいの額を見る</b>契約は事業の一部です。事業ごとの予算と、実際に使った額は、区の${ext('https://www.city.setagaya.lg.jp/02022/31209.html', '予算書')}・${ext('https://www.city.setagaya.lg.jp/02003/6217.html', '決算書')}にあります（どの事業の契約かは、この資料には書かれていません）。</li>
    </ol>
    <div class="tell"><b>問い合わせや請求のときに伝える情報</b><pre id="tellText">${esc(tell)}</pre><button type="button" class="btn small" data-copy="tellText">この内容をコピー</button><span class="copied" role="status" aria-live="polite"></span></div>
  </section>`;
}
function pageContract(id) {
  const r = BY_ID.get(id) || BY_ID.get(ALIAS[id]);
  if (!r) return pageNotFound();
  // 年度は、いつもこの契約の年度にそろえる（年度の切りかえは、同じ件名のほかの年度の契約へ進む）。前の番号で来たら、いまの番号にする
  if (Y !== r.fy || id !== r.id) { Y = r.fy; history.replaceState(history.state, '', U('c/' + r.id, r.fy)); }
  const c = CAT[r.k], x = r.x, kind = KIND[r.src], ser = seriesOf(r), others = r.c.rows.filter(o => o !== r && o.fy === r.fy).sort(byAmount);
  const twin = y => { const rs = ser.filter(o => o.fy === y); return rs.find(o => o.c === r.c) || [...rs].sort(byAmount)[0]; };
  switchOverride = `${YEARS.map(y => { const o = y === r.fy ? r : twin(y), sm = `<small${PARTIAL[y] ? ' class="part"' : ''}>${PARTIAL[y] ? partNote(y) : '年度'}</small>`;
    return o ? `<a href="${U('c/' + o.id, y)}"${y === r.fy ? ' aria-current="true"' : ''} title="${y === r.fy ? 'いま見ている契約' : '同じ件名の、この年度の契約へ'}">令和${y - 2018}${sm}</a>` : `<span class="off" title="この年度に、同じ件名の契約は見つかりません">令和${y - 2018}<small class="part">なし</small></span>`; }).join('')}`;
  switchLabel = '同じ件名の契約の、年度の切りかえ';
  // 期間の図: 契約日の年度のはじめから、終わりの年度の終わりまでを1本の帯にする
  const fy0 = Math.min(r.fy, +r.d.slice(0, 4) - (+r.d.slice(5, 7) < 4 ? 1 : 0)), fyEnd = +r.e.slice(0, 4) - (+r.e.slice(5, 7) < 4 ? 1 : 0);
  const t0 = Date.parse(`${fy0}-04-01`), t1 = Date.parse(`${fyEnd + 1}-04-01`), pos = d => (Date.parse(d) - t0) / (t1 - t0) * 100;
  const fyList = Array.from({ length: fyEnd - fy0 + 1 }, (_, i) => fy0 + i);
  // 同じ件名の、年度ごとの動き。契約金額がどれにものっていないとき（見積合せの単価契約）は、落札した見積額でくらべる
  const useWin = ser.every(o => !has(o)) && ser.some(o => o.x.win), useSale = ser.every(sold);
  const val = o => (useWin ? o.x.win || 0 : useSale ? o.sale : o.a || 0), valName = useWin ? '落札した見積額' : useSale ? '区に入る額' : '金額';
  const hist = YEARS.map(y => ({ y, rs: ser.filter(o => o.fy === y).sort(byAmount) }));
  const flat = hist.flatMap(h => h.rs);
  const changes = [];
  for (let i = 1; i < hist.length; i++) {
    const a = hist[i - 1], b = hist[i];
    if (!a.rs.length || !b.rs.length) continue;
    const ca = new Set(a.rs.map(o => o.c)), cb = new Set(b.rs.map(o => o.c));
    const sa = sum(a.rs, val), sb = sum(b.rs, val), same = [...cb].some(o => ca.has(o)), comparable = useWin || useSale || [...a.rs, ...b.rs].every(has), path = same ? null : linkBetween(ca, cb);
    const cond = [];   // 金額のほかに、資料から分かる条件のちがい
    const sp = rs => [...new Set(rs.map(o => span(o.d, o.e)))].join('・'), fm = rs => [...new Set(rs.map(formOf))].join('・'), hw = rs => [...new Set(rs.map(o => HOW[o.how]))].join('・');
    if (sp(a.rs) !== sp(b.rs)) cond.push(`期間が ${sp(a.rs)} → ${sp(b.rs)}`);
    if (a.rs.length !== b.rs.length) cond.push(`契約の数が ${a.rs.length}件 → ${b.rs.length}件`);
    if (fm(a.rs) !== fm(b.rs)) cond.push(`契約のかたちが ${fm(a.rs)} → ${fm(b.rs)}`);
    if (hw(a.rs) !== hw(b.rs)) cond.push(`決め方が ${hw(a.rs)} → ${hw(b.rs)}`);
    changes.push(`<li><b>${reiwa(a.y)} → ${reiwa(b.y)}</b>${!comparable || (PARTIAL[b.y] && !useWin && a.rs.length !== b.rs.length) ? '' : `${valName}は ${esc(yen(sa))} → ${esc(yen(sb))}（${esc(signed(sb - sa))}${sa ? `、${sb >= sa ? '+' : '−'}${Math.abs((sb - sa) / sa * 100).toFixed(1)}%` : ''}）。`}${same ? '相手は同じです。' : path ? `相手の名前が ${esc([...ca].map(o => o.name).join('、'))} から ${esc([...cb].map(o => o.name).join('、'))} に変わっていますが、会社の交代ではありません（${esc(linkText(path))}。${ext(path.at(-1).source, '公式の発表')}）。` : `相手が ${esc([...ca].map(o => o.name).join('、'))} から ${esc([...cb].map(o => o.name).join('、'))} に変わっています${[...ca].some(p => [...cb].some(q => alike(p.name, q.name))) ? '（名前がよく似ています。表記のちがいか、別の相手かは確かめていません）' : ''}。`}${cond.length ? `<span class="cond">条件のちがい: ${esc(cond.join('、'))}。</span>` : ''}</li>`);
  }
  const flags = [...r.f].map(f => `<li><b>${esc(FLAG[f][0])}</b>${esc(flagText(f, r))}</li>`).join('');
  const kv = (dt, dd, note = '') => (dd ? `<div><dt>${dt}</dt><dd>${dd}${note ? `<small>${note}</small>` : ''}</dd></div>` : '');
  const howNote = { z: r.src === 'z' ? '区の資料には、随意契約にした理由は書かれていません' : '', m: `見積日 ${x.est ? esc(jdate(x.est)) : ''}。${x.bids ? `${num(x.bids.length)}社が名前をつらねています` : ''}`, b: esc(HOW_LEAD.b) }[r.how];
  // 契約金額と、落札した見積額の関係が読みとれないとき（ふつうは契約金額＝見積額×1.1）
  const gap = has(r) && x.win && Math.abs(r.a - x.win * 1.1) >= 1;
  const perMonth = o => { const v = useWin ? o.x.win : useSale ? o.sale : o.a; return v ? yen(v / Math.max(months(o), 1)) : '—'; };
  const diff = (o, f) => { const i = flat.indexOf(o); const p = flat.slice(0, i).reverse().find(q => q.fy < o.fy); return p && f(p) !== f(o) ? ' class="chg"' : ''; };
  app.innerHTML = `<div class="page">
    <nav class="crumb"><a href="${U('', r.fy)}">ホーム</a><a href="${U('field/' + r.k, r.fy)}">${esc(c.name)}</a><span>契約</span></nav>
    <article class="contract">
      <header class="khead">
        <p class="khead-meta">${chip(r.k)}${listTags(r)}<span>${esc(reiwa(r.fy))}</span></p>
        <h1>${esc(r.t)}</h1>
        <p class="khead-v">${r.c.kind === 'blank' ? esc(vendorText(r)) : compLink(r.c, r.fy)}${r.v && norm(r.v) !== norm(r.c.name) && !r.c.kind ? `<small>原本の書き方: ${esc(r.v)}</small>` : ''}</p>
        ${sold(r) ? `<p class="khead-amt sold">${big(r.sale, 'xl')}<span class="raw">${num(r.sale)}円<b class="basis-big">${SOLD}。区に入る額</b></span></p>`
    : has(r) ? `<p class="khead-amt">${big(r.a, 'xl')}<span class="raw">${num(r.a)}円<b class="basis-big${months(r) > 12.5 ? ' long' : ''}">${esc(basis(r))}</b></span></p>`
    : `<p class="khead-amt none"><span class="na-big">契約金額の記載なし<small>単価契約</small></span>${x.win ? `<span class="raw">落札した見積額 <b>${esc(yenLong(x.win))}</b>（${num(x.win)}円）</span>` : ''}</p>`}
      </header>
      <div class="period" role="img" aria-label="契約の期間: ${esc(jdate(r.d))}から${esc(jdate(r.e))}まで">
        <div class="period-track" style="--n:${fyList.length}">${fyList.map(y => `<span><small>${esc(reiwa(y))}</small></span>`).join('')}
          <i class="period-bar" style="--l:${pos(r.d)}%;--r:${100 - Math.min(100, pos(r.e) + 100 / ((t1 - t0) / 864e5))}%"></i></div>
        <p class="period-text"><b>${esc(jdate(r.d))}</b> に契約　→　<b>${esc(jdate(r.e))}</b> まで<span>（${esc(span(r.d, r.e))}）</span></p>
      </div>
      ${gap ? `<aside class="notice unknown"><b>契約金額と見積額の関係は、確認できていません</b><p>契約金額は ${esc(yenLong(r.a))}、落札した見積額は ${esc(yenLong(x.win))} で、${(r.a / x.win).toFixed(1)}倍のひらきがあります。どちらも原本のとおりですが、原本には、見積額が何の範囲の金額か（月額・年額・一部の品目など）の説明がありません。ほかの見積合せでは、契約金額は見積額のちょうど1.1倍（消費税ぶん）になっているものがほとんどです（${num(INFO.tax[0])}件のうち${num(INFO.tax[1])}件）。</p><p>このサイトでは、これ以上は確かめられません。<a href="#askbox">確かめる方法と、区に伝える情報</a>を下にまとめました。</p></aside>` : ''}
      <dl class="kv">
        ${kv('契約日', esc(jdate(r.d)))}
        ${kv('工（納）期', esc(jdate(r.e)), '仕事を終える・品物を納める期限')}
        ${kv('契約相手方', esc(vendorText(r)))}
        ${sold(r) ? kv('売った額', esc(yenLong(r.sale)), `${num(r.sale)}円。区が相手に売った額で、お金は区に入ります。区が払う額ではないので、このサイトの合計には入れていません。${more('notes')}`) : kv('契約金額', has(r) ? esc(yenLong(r.a)) : '記載なし', has(r) ? `${num(r.a)}円。${esc(basis(r))}${months(r) > 12.5 ? `（1か月あたり 約${esc(yen(r.a / months(r)))}）` : ''}` : `単価契約のため、この資料には総額がのっていません。${more('notes')}`)}
        ${kv('決め方', esc(x.method || HOW[r.how]), howNote)}
        ${x.planned ? kv('予定価格', esc(yenLong(x.planned)), `${num(x.planned)}円。区があらかじめ見積もった上限の額`) : ''}
        ${x.rate != null ? kv('落札率', `${x.rate.toFixed(2)}%<span class="meter" aria-hidden="true"><i style="--v:${Math.min(1, x.rate / 100)}"></i></span>`, '契約金額 ÷ 予定価格（原本の数字）') : ''}
        ${kv('契約番号', esc(x.no || ''), x.type ? esc(x.type) : '')}
        ${kv(r.src === 'm' ? '履行場所' : '工事箇所', esc(x.place || ''))}
        ${kv(r.src === 'm' ? '種別・概要' : '工事概要', esc(x.outline || ''))}
        ${kv('担当', esc(DEPT[r.o]), `${r.o ? '教育総務課' : '経理課'}が取りあつかった契約（区の資料の分け方）`)}
        ${kv('分野', `<a href="${U('field/' + r.k, r.fy)}">${esc(c.name)}</a>`, `${c.bySource ? '区が工事の契約として公表している資料にのっているため' : r.kw ? `件名に「${esc(r.kw)}」が入っているため（このサイトの分け方）` : 'どの分野の言葉も入っていなかったため'} ${more('method')}`)}
        ${r.pl.length ? kv('場所・対象', r.pl.map(p => `<a class="pchip" href="${U('find', r.fy)}?p=${p}">${esc(PLACE[p].name)}</a>`).join(''), '件名などの言葉から付けた、横断してさがすための札') : ''}
      </dl>
      ${x.reason ? `<section class="reason"><h2>随意契約にした理由<small>区の資料の文のまま</small></h2><blockquote>${esc(x.reason)}</blockquote></section>` : ''}
      ${x.note ? `<aside class="notice plain"><b>原本の欄外の注記</b><p>${esc(x.note)}</p></aside>` : ''}
      ${flags ? `<aside class="notice plain"><b>この契約を読むときの注意</b><ul class="flags">${flags}</ul><p>${more('words')}</p></aside>` : ''}
      <p class="source">${sym('doc')}<span>原本: ${ext(srcUrl(r.s, r.p), `${SRC[r.s].name}のPDF`)} ${esc(whereText(r))}${x.also ? `　／　${ext(srcUrl(...x.also), `${SRC[x.also[0]].name}のPDF`)} PDFの${x.also[1]}ページ` : ''}
        <small>ページの中では、${x.no ? `契約番号「${esc(x.no)}」か、` : ''}件名「${esc(r.t.slice(0, 22))}${r.t.length > 22 ? '…' : ''}」でさがせます。${x.also ? '同じ契約が2つの資料にのっています。理由は前者、予定価格と落札率は後者によります。' : ''}</small></span></p>
    </article>

    ${x.bids?.length ? `<section class="block">
      ${sec('Estimates', '各社の見積をくらべる', `この契約は、${num(x.bids.length)}社のなかから見積合せで相手を決めています。金額の小さい順にならべました。`)}
      ${bidsFig(r)}
    </section>` : ''}

    <section class="block">
      ${sec('History', '同じ件名の契約をたどる', '「令和○年度」などの年度の言葉をのぞいて、件名がまったく同じ契約をつないでいます。上の年度の切りかえでも、ほかの年度の契約へ進めます。')}
      ${ser.length > 1 ? `
        <aside class="notice plain tight"><p><b>件名が同じでも、頼んだ量・対象の施設・仕事の範囲が同じとは限りません。</b>区の資料には仕様がのっていないので、ここでは資料から分かる条件（期間・契約のかたち・決め方・相手）をならべ、前の年度から変わったところに印（<i class="chg-key"></i>）をつけています。</p></aside>
        ${ser.some(o => val(o)) ? columns(hist.map(h => ({ label: `令和${h.y - 2018}`, sub: PARTIAL[h.y] ? partNote(h.y) : '年度', v: sum(h.rs, val), hot: h.y === r.fy, hatch: !!PARTIAL[h.y] && !useWin, tip: `${yearName(h.y)}\n${h.rs.length ? `${useWin ? '落札した見積額 ' : ''}${yenLong(sum(h.rs, val))}` : '同じ件名の契約は見つかりません'}\n${[...new Set(h.rs.map(o => o.c.name))].join('、')}` })), { label: `同じ件名の契約の、年度ごとの${valName}` }) : ''}
        ${useWin ? '<p class="fig-note">この契約は金額がのっていない単価契約なので、落札した見積額（見込みの数量での合計）でくらべています。</p>' : ''}
        ${changes.length ? `<ul class="changes">${changes.join('')}</ul>` : ''}
        <div class="table-wrap"><table class="hist cards"><thead><tr><th>年度</th><th>契約日</th><th>相手</th><th>決め方</th><th>期間</th><th>契約のかたち</th><th class="r">契約金額</th><th class="r">1か月あたり</th></tr></thead><tbody>
        ${flat.map(o => `<tr${o === r ? ' class="me"' : ''}><th scope="row">${esc(reiwa(o.fy))}${o === r ? '<em class="tag">いま見ている契約</em>' : ''}</th>
          <td data-l="契約日"><a href="${U('c/' + o.id, o.fy)}">${esc(jdate(o.d))}</a></td>
          <td data-l="相手"${diff(o, q => q.c)}>${esc(o.c.name)}</td>
          <td data-l="決め方"${diff(o, q => q.how)}>${esc(HOW[o.how])}</td>
          <td data-l="期間"${diff(o, q => span(q.d, q.e))}>${esc(span(o.d, o.e))}</td>
          <td data-l="契約のかたち"${diff(o, formOf)}>${esc(formOf(o))}</td>
          <td data-l="${useWin ? '契約金額（見積額）' : '契約金額'}" class="r">${esc(amtText(o))}</td>
          <td data-l="1か月あたり" class="r">${esc(perMonth(o))}</td></tr>`).join('')}
        </tbody></table></div>
        <p class="fig-note">「1か月あたり」は、${useWin ? '落札した見積額' : '契約金額'}を期間の月数で割った、このサイトの計算です。期間の長さがちがう年度をくらべるための目安で、原本の数字ではありません。</p>`
    : `<p class="empty">ほかの年度に、同じ件名の契約は見つかりませんでした。件名が少しでもちがうと、つながりません。<a href="${U('find', 'all')}?q=${encodeURIComponent(r.t.normalize('NFKC').replace(/令和\s*\d+\s*年度?/g, '').replace(/[（(].*?[）)]/g, '').trim().slice(0, 12))}">似た件名をさがす</a></p>`}
    </section>
    <section class="block">${askBox(r)}</section>
    ${others.length && !r.c.kind ? `<section class="block">
      ${sec('Same company', `${esc(r.c.name)} との、ほかの契約`, `${esc(reiwa(r.fy))}の${num(others.length)}件のうち、金額の大きいものです。`)}
      <ol class="clist compact">${others.slice(0, 5).map(o => crow(o, o.fy)).join('')}</ol>
      <p class="more"><a class="btn" href="${U('company/' + r.c.slug, r.fy)}">この相手の契約をぜんぶ見る ${sym('arrow')}</a></p>
    </section>` : ''}
  </div>`;
}

// ---- 年度でくらべる ----
const short = v => (v >= 1e8 ? `${(v / 1e8).toFixed(v >= 1e10 ? 0 : 1)}億` : v >= 1e4 ? `${num(v / 1e4)}万` : v ? num(v) : '0');
function pageTrend() {
  const cur = Y === 'all' ? LAST_FULL : Y, prev = YEARS.includes(cur - 1) ? cur - 1 : null;
  // 同じ月どうしの比較は、月ごとに公表される随意契約（物品・委託）だけで行う
  const common = Math.max(...YEARS.map(floorOf)), pm = Object.values(PARTIAL)[0];
  const fair = pm ? ROWS.filter(r => r.src === 'z' && pm.includes(+r.d.slice(5, 7)) && r.a >= common) : null;
  // 同じ件名どうしの、前の年度とのちがい
  let movers = [], swapped = [], born = [], gone = [], pairs = 0, noAmt = 0;
  if (prev) {
    for (const [, rs] of SERIES) {
      if (rs.every(sold)) continue;
      const a = rs.filter(r => r.fy === prev), b = rs.filter(r => r.fy === cur);
      if (!a.length || !b.length) continue;
      pairs++;
      const priced = [...a, ...b].every(has), sa = sum(a), sb = sum(b), ca = new Set(a.map(r => r.c)), cb = new Set(b.map(r => r.c)), head = [...b].sort(byAmount)[0];
      if (priced) movers.push({ r: head, sa, sb, d: sb - sa, longer: a.some(r => r.f.includes('y')) || b.some(r => r.f.includes('y')), sp: [span(a[0].d, a[0].e), span(head.d, head.e)] }); else noAmt++;
      if (!b.some(r => ca.has(r.c))) swapped.push({ r: head, sa, sb, priced, path: linkBetween(ca, cb), near: [...ca].some(p => [...cb].some(q => alike(p.name, q.name))), from: [...ca].map(c => c.name).join('、'), to: [...cb].map(c => c.name).join('、') });
    }
    const keyIn = y => new Set(ROWS.filter(r => r.fy === y && r.sr >= 0).map(r => r.sr));
    const inPrev = keyIn(prev), inCur = keyIn(cur);
    // 資料そのものが片方の年度に無いもの（工事請負契約締結状況）は、「はじめて」「見当たらない」に入れない
    born = ROWS.filter(r => r.fy === cur && !sold(r) && kindIn(r.src, prev) && (r.sr < 0 || !inPrev.has(r.sr))).sort(byAmount);
    gone = ROWS.filter(r => r.fy === prev && !sold(r) && kindIn(r.src, cur) && (r.sr < 0 || !inCur.has(r.sr))).sort(byAmount);
  }
  const fairPair = !!prev && !PARTIAL[cur];
  const mrow = m => `<li><a class="crow" href="${U('c/' + m.r.id, m.r.fy)}"><span class="crow-main"><b>${esc(m.r.t)}</b><span class="crow-v">${esc(m.r.c.name)}</span></span>
    <span class="crow-meta">${chip(m.r.k)}${howTag(m.r)}${m.sp[0] !== m.sp[1] ? `<em class="tag warn">期間が ${esc(m.sp[0])} → ${esc(m.sp[1])}</em>` : m.longer ? '<em class="tag">1年ごえの契約をふくむ</em>' : ''}<span>${esc(yen(m.sa))} → ${esc(yen(m.sb))}</span></span>
    <span class="crow-amt delta"><b>${esc(signed(m.d))}</b></span></a></li>`;
  const srow = m => `<li><a class="crow" href="${U('c/' + m.r.id, m.r.fy)}"><span class="crow-main"><b>${esc(m.r.t)}</b><span class="crow-v">${esc(m.from)} → ${esc(m.to)}</span>${m.path ? `<span class="crow-hit">${esc(linkText(m.path))}</span>` : m.near ? '<span class="crow-hit">名前がよく似ています。表記のちがいか、別の相手かは確かめていません</span>' : ''}</span>
    <span class="crow-meta">${chip(m.r.k)}${howTag(m.r)}${m.path ? `<em class="tag link">${LINK_KIND[m.path.at(-1).kind][0]}</em>` : ''}${m.priced ? `<span>${esc(yen(m.sa))} → ${esc(yen(m.sb))}</span>` : ''}</span><span class="crow-amt">${amtCell(m.r)}</span></a></li>`;
  const up = movers.filter(m => m.d > 0).sort((a, b) => b.d - a.d), down = movers.filter(m => m.d < 0).sort((a, b) => a.d - b.d), flatN = movers.filter(m => m.d === 0).length;
  swapped.sort((a, b) => b.sb - a.sb);
  const renamed = swapped.filter(m => m.path), replaced = swapped.filter(m => !m.path);
  const early = ROWS.filter(r => !late(r));
  const cats = byCat(early).map(x => x.c).sort((a, b) => sum(early.filter(r => r.k === b.id)) - sum(early.filter(r => r.k === a.id)));
  const mini = c => { const rs = early.filter(r => r.k === c.id), lt = ROWS.filter(r => r.k === c.id && late(r) && r.fy === cur), max = Math.max(...YEARS.map(y => sum(rs.filter(r => r.fy === y))), 1);
    return `<li><a class="mini-name" href="${U('field/' + c.id)}">${icon(c.id)}${esc(c.name)}</a>
      <span class="mini-bars">${YEARS.map(y => { const v = sum(rs.filter(r => r.fy === y)); return `<span class="mini-col" tabindex="0" data-tip="${esc(`${c.name}　${yearName(y)}\n${yenLong(v)}\n${num(rs.filter(r => r.fy === y).length)}件`)}"><i class="${PARTIAL[y] ? 'hatch' : ''}${y === Y ? ' hot' : ''}" style="--v:${v / max}"></i><b>${esc(short(v))}</b><small>令和${y - 2018}</small></span>`; }).join('')}</span>
      ${lt.length ? `<span class="mini-late">ほかに、${LATE_FROM}からの資料（入札の工事など）${esc(yen(sum(lt)))}。<a href="${U('field/' + c.id, cur)}">分野のページ</a>では合わせて ${esc(yen(sum(lt) + sum(rs.filter(r => r.fy === cur))))}</span>` : ''}</li>`; };
  // せまい画面では、一覧のはじめの4件だけ出して、つづきはたたむ（広い画面では開いておく）
  const fold = items => !items.length ? '<ol class="clist compact"><li class="empty">ありません。</li></ol>' : `<ol class="clist compact">${items.slice(0, 4).join('')}</ol>${items.length > 4 ? `<details class="minis-more" data-wide><summary>つづきの${items.length - 4}件も見る</summary><ol class="clist compact" start="5">${items.slice(4).join('')}</ol></details>` : ''}`;
  const jump = [['t-total', '年度ごとの合計'], ['t-kinds', '資料ごとの件数'], ['t-fields', '分野ごとの動き'], ...(prev ? [['t-same', 'ふえた・へった契約'], ['t-swap', '相手の名前が変わった契約'], ...(fairPair ? [['t-new', 'はじめて・見当たらない件名']] : [])] : [])];
  app.innerHTML = `<div class="page">
    ${sec('Year by year', '年度でくらべる', `令和${YEARS[0] - 2018}年度から令和${YEARS.at(-1) - 2018}年度までの動きです。`)}
    <nav class="jump" aria-label="このページの中の移動">${jump.map(([id, t]) => `<a href="#${id}">${esc(t)}</a>`).join('')}</nav>
    ${prev ? `<aside class="summary"><b>${esc(reiwa(prev))} → ${esc(yearName(cur))} のまとめ</b><ul>
      <li>両方の年度にある、同じ件名の契約は <b>${num(pairs)}</b>種類。金額が <a href="#t-same">ふえた ${num(up.length)}</a>・<a href="#t-same">へった ${num(down.length)}</a>・同じ ${num(flatN)}${noAmt ? `（金額の記載がなく、くらべられない ${num(noAmt)}）` : ''}。</li>
      <li>相手の名前が変わったのは <a href="#t-swap"><b>${num(swapped.length)}</b>種類</a>。そのうち <b>${num(renamed.length)}</b>種類は、社名の変更・合併などと公式の発表で確かめられたもので、会社の交代ではありません。</li>
      ${fairPair ? `<li><a href="#t-new">はじめて出てきた件名 ${num(born.length)}件、見当たらない件名 ${num(gone.length)}件</a>。</li>` : ''}</ul></aside>` : ''}
    ${yearNotes('all')}
    <section class="block two" id="t-total" tabindex="-1">
      <div>
        ${sec('Total', '年度ごとの契約金額')}
        ${yearCols(ROWS, '年度ごとの契約金額の合計', y => U('', y))}
        ${figNotes(ROWS)}${yearTable(ROWS)}
      </div>
      ${fair ? `<div>
        ${sec('Same months', `${pm[0]}〜${pm.at(-1)}月どうしでくらべる`, `途中までの年度があるので、月ごとに公表される随意契約（物品・委託）について、どの年度も${pm[0]}〜${pm.at(-1)}月に結んだ・${esc(yen(common))}以上の契約だけにそろえました。`)}
        ${yearCols(fair, `${pm[0]}〜${pm.at(-1)}月に結んだ${yen(common)}以上の随意契約（物品・委託）の金額`)}
        ${tableTwin('表で見る', ['年度', '契約金額の合計', '件数'], YEARS.map(y => { const rs = fair.filter(r => r.fy === y); return [reiwa(y), yenLong(sum(rs)), num(rs.length) + '件']; }))}
      </div>` : ''}
    </section>
    <section class="block" id="t-kinds" tabindex="-1">
      ${sec('By source', '資料ごとの件数', '契約の決め方の割合ではありません。入札は、区のサイトに一覧がある工事の一部だけです。数字を押すと、その資料の一覧がひらきます。')}
      <div class="table-wrap"><table><thead><tr><th>資料</th><th>決め方</th>${YEARS.map(y => `<th class="r">${esc(yearName(y))}</th>`).join('')}</tr></thead><tbody>
      ${KINDS.map(k => `<tr><th scope="row">${esc(k.short)}</th><td>${[...new Set(ROWS.filter(r => r.src === k.id).map(r => HOW[r.how]))].join('・')}</td>${YEARS.map(y => `<td class="r">${kindIn(k.id, y) ? `<a href="${U('find', y)}?r=${k.id}">${num(k.byYear[y].n)}件</a>` : '資料なし'}</td>`).join('')}</tr>`).join('')}
      </tbody></table></div>
    </section>
    <section class="block" id="t-fields" tabindex="-1">
      ${sec('Fields', '分野ごとの動き', `年度をそろえてくらべるため、${LATE_FROM}からしか公表されていない「${esc(KIND.n.name)}」（入札の工事など）は、棒に入れていません。入れた額は、分野ごとに下に書いています。分野ごとに、たての目もりがちがいます。`)}
      <ul class="minis">${cats.slice(0, 8).map(mini).join('')}</ul>
      <details class="minis-more" id="minisMore"><summary>のこりの${cats.length - 8}分野も見る</summary><ul class="minis">${cats.slice(8).map(mini).join('')}</ul></details>
      ${Object.keys(PARTIAL).length ? `<p class="fig-note"><i class="hatch-key"></i>しま模様は、年度の途中までの数字です（${Object.keys(PARTIAL).map(y => reiwa(+y)).join('、')}）。棒を押す・Tabキーで選ぶと、くわしい数字が出ます。</p>` : ''}
      ${tableTwin('表で見る', ['分野', ...YEARS.map(y => yearName(y))], cats.map(c => [c.name, ...YEARS.map(y => yenLong(sum(early.filter(r => r.k === c.id && r.fy === y))))]))}
    </section>
    ${prev ? `<section class="block" id="t-same" tabindex="-1">
      ${sec('Same title', `同じ件名の契約は、どう変わった？`, `${esc(reiwa(prev))}と${esc(yearName(cur))}の両方にある、同じ件名の契約（${num(pairs)}種類）をくらべました。件名が同じでも、期間や頼んだ量が同じとは限りません。期間が変わったものには札をつけています。金額のちがいの理由は、区の資料には書かれていません。`)}
      ${PARTIAL[cur] ? `<aside class="notice"><b>読むときの注意</b><ul><li>${esc(yearName(cur))}は年度の途中です。あとの月に結ばれる契約は、まだ入っていません。</li></ul></aside>` : ''}
      <div class="two">
        <div><h3 class="h3">金額がふえた契約<small>${num(up.length)}種類のうち、大きい順</small></h3>${fold(up.slice(0, 8).map(mrow))}</div>
        <div><h3 class="h3">金額がへった契約<small>${num(down.length)}種類のうち、大きい順</small></h3>${fold(down.slice(0, 8).map(mrow))}</div>
      </div>
    </section>
    <section class="block" id="t-swap" tabindex="-1">
      ${sec('Names', '相手の名前が変わった契約', `同じ件名で、相手の名前が前の年度とちがう契約（${num(swapped.length)}種類）です。名前が変わっても、会社が交代したとは限らないので、2つに分けています。`)}
      <h3 class="h3">社名の変更・合併などで、名前が変わったもの<small>${num(renamed.length)}種類。会社の公式の発表で確かめた組だけ</small></h3>
      ${fold(renamed.slice(0, 12).map(srow))}
      <details class="twin"><summary>確かめた社名の変更・合併の一覧（${num(LINKS.length)}組）と出典</summary><div class="table-wrap"><table><thead><tr><th>前の名前</th><th>あとの名前</th><th>種類</th><th>日付</th><th>出典</th></tr></thead><tbody>
      ${LINKS.map(l => `<tr><th scope="row">${compLink(l.a, 'all')}</th><td>${compLink(l.b, 'all')}</td><td>${LINK_KIND[l.kind][0]}<br><small>${LINK_KIND[l.kind][1]}</small></td><td>${esc(ymd(l.date))}</td><td>${esc(l.by)} ${ext(l.source, '公式の発表')}</td></tr>`).join('')}
      </tbody></table></div></details>
      <h3 class="h3">それ以外（相手の名前が別のもの）<small>${num(replaced.length)}種類のうち、金額の大きい順</small></h3>
      <p class="fig-note">会社が入れかわったものが中心ですが、まだ確かめていない社名の変更や、原本の表記のちがいがふくまれていることがあります。名前がよく似ているものには、その旨を書いています。</p>
      ${fold(replaced.slice(0, 12).map(srow))}
    </section>
    ${fairPair ? `<section class="block" id="t-new" tabindex="-1">
      <div class="two">
        <div><h3 class="h3">${esc(reiwa(cur))}に、はじめて出てきた件名<small>${num(born.length)}件のうち、大きい順</small></h3>${fold(born.slice(0, 6).map(r => crow(r, r.fy)))}</div>
        <div><h3 class="h3">${esc(reiwa(prev))}にあって、${esc(reiwa(cur))}に見当たらない件名<small>${num(gone.length)}件のうち、大きい順</small></h3>${fold(gone.slice(0, 6).map(r => crow(r, r.fy)))}</div>
      </div>
      <p class="fig-note">件名が少し変わっただけでも、別の件名として数えます。また、何年かぶんをまとめて結ぶ契約は、結んだ年度にだけ出てきます。「見当たらない」は、仕事がなくなったという意味ではありません。${kindIn('n', cur) && !kindIn('n', prev) ? `${LATE_FROM}から公表がはじまった「${esc(KIND.n.name)}」の契約は、この2つの一覧に入れていません。` : ''}</p>
    </section>` : ''}` : `<section class="block"><p class="empty">${esc(reiwa(cur))}より前の年度のデータが無いので、前の年度とのくらべはできません。上の切りかえで、ほかの年度をえらんでください。</p></section>`}
  </div>`;
  // せまい画面では、のこりの分野と一覧のつづきをたたんでおく
  for (const d of app.querySelectorAll('#minisMore, details[data-wide]')) d.open = innerWidth >= 760;
}

// ---- サイトについて ----
function pageAbout() {
  const z = ROWS.filter(r => r.src === 'z'), zFiles = SRC.filter(s => s.kind === 'z' && !s.missing), exFiles = SRC.filter(s => s.kind !== 'z');
  const man = k => ROWS.filter(r => r.src === k && r.f.includes('m')).length;
  const floorsK = INFO.floorsK, kFloorText = [...new Set(Object.values(floorsK))].map(f => { const ys = Object.keys(floorsK).filter(y => floorsK[y] === f); return `${ys.length > 1 ? `令和${ys[0] - 2018}〜${ys.at(-1) - 2018}年度` : reiwa(+ys[0])}は${yen(f)}をこえるもの`; }).join('、');
  const REFS = [
    ['Web Design Clip', '東京都防犯ネットワーク', 'https://www.bouhan.metro.tokyo.lg.jp/', '最初の画面のすぐ下にならぶ「見る・投稿する・作る」の入口カード（小さな説明＋大きな動詞＋丸い矢印）、丸みのある白いメニュー', 'ホームの「見る・さがす・くらべる」の3つの入口、ヘッダーのメニュー'],
    ['SANKOU!', 'doda PRESENTS: パ・リーグ球団 仕事図鑑2026', 'https://dodasports.doda.jp/shigotozukan/2026/', '番号つきの図鑑カード（No.001＋絵＋縦長の英字＋日本語名）、白い帯にのせた見出し、まわりに散らした小さな絵、水色がかった灰色の地', '分野の図鑑カード、ホームの見出しと絵、全体の色'],
    ['MUUUUU.ORG', '帝国データバンク', 'https://www.tdb.co.jp/', '会社名を入れる大きな検索窓、カードにつける分類の札、「● 英字の小見出し＋日本語の見出し」', 'ホームと「さがす」の検索窓、契約の行につく分野の札、各章の見出し'],
  ];
  const TOC = [
    ['scope', 'どの契約がのっているか知りたい', 'のっている契約、のっていない契約'],
    ['bid', '入札の結果を調べたい', '入札の結果を調べるには'],
    ['notes', '金額の読み方を知りたい', '数字を読むときの注意'],
    ['words', 'ことばの意味を知りたい', 'ことば'],
    ['method', '数字が正しいか確かめたい', 'データの作り方と、確かめ方'],
    ['more', '資料に無いことを知りたい', 'もっとくわしく知りたいとき'],
    ['source', 'もとの資料を見たい', '出典'],
    ['design', 'デザインについて', 'デザインの参考'],
  ];
  const h = id => `<h3 class="h3" id="${id}" tabindex="-1">${TOC.find(t => t[0] === id)[2]}</h3>`;
  app.innerHTML = `<div class="page about">
    ${sec('About', 'このサイトについて', '世田谷区が公表している契約の資料（PDF）を読み取り、分野・会社・年度からさがせるようにした、非公式のサイトです。')}
    <nav class="toc" aria-label="このページの目次"><b>知りたいことから</b><ul>${TOC.map(([id, want, title]) => `<li><a href="${U('about')}?at=${id}"><span>${esc(want)}</span><small>${esc(title)}</small></a></li>`).join('')}</ul></nav>
    <section class="block">
      ${h('scope')}
      ${coverFig()}
      <div class="table-wrap"><table><thead><tr><th>区の資料</th><th>中身</th><th>入っている契約日</th><th class="r">件数</th></tr></thead><tbody>
      ${KINDS.map(k => `<tr><th scope="row">${ext(k.url, k.name)}</th><td>${esc(k.what)}</td><td>${esc(jdate(k.from))}〜${esc(jdate(k.to))}</td><td class="r"><a href="${U('find', 'all')}?r=${k.id}">${num(k.n)}件</a></td></tr>`).join('')}
      </tbody></table></div>
      <ul class="plain">
        <li>随意契約（物品・委託）は、PDFの見出しによると、区長部局のぶんは予定価格が${[...new Set(YEARS.map(floorOf))].map(f => { const ys = YEARS.filter(y => floorOf(y) === f); return `${ys.length > 1 ? `令和${ys[0] - 2018}〜${ys.at(-1) - 2018}年度` : reiwa(ys[0])}は${yen(f)}以上`; }).join('、')}の契約です。随意契約（工事）は、${esc(kFloorText)}です。</li>
        <li>金額の小さい契約（少額随意契約）は、どの資料でものぞかれています。</li>
        <li>「工事請負契約締結状況」には随意契約の行もあり、そのうち${num(INFO.dup)}件は「随意契約締結状況（工事請負契約）」にも同じ契約がのっていました（件名と契約金額が同じ）。1件にまとめ、理由と、予定価格・落札率の両方を出しています。</li>
        <li>見積合せで、落札者が決まらなかった（不調の）${num(INFO.fucho)}件は、契約になっていないので、一覧に入れていません。</li>
        ${INFO.later?.length ? `<li>見積合せ結果には、まだ始まっていない年度（${[...new Set(INFO.later.map(l => reiwa(l.fy)))].join('・')}）の4月1日から始まる契約が${num(INFO.later.length)}件のっています（${INFO.later.map(l => `${ext(srcUrl(l.s, l.p), l.t)}`).join('、')}）。その年度のほかの資料がそろってから入れます。</li>` : ''}
        <li>区は、随意契約（物品・委託）を翌々月の末ごろに、見積合せ結果を実施のつど、公表しています。</li>
      </ul>
    </section>
    <section class="block">
      ${h('bid')}
      <p>区のサイトにある入札の一覧は、予定価格3,000万円以上1億8,000万円未満の工事（${LATE_FROM}から）だけです。それ以外の入札（物品や委託、小さい工事・大きい工事）は、区の「${ext('https://www.city.setagaya.lg.jp/02234/8004.html', '入札結果')}」のページから、東京都内の自治体が共同で使う「${ext('https://www.e-tokyo.lg.jp/choutatu_ppij/cmn/tmg/cmn/jsp/indexQ.jsp', '東京電子自治体共同運営 電子調達サービス')}」で1件ずつ調べる形になっています。</p>
      <ol class="plain num">
        <li>電子調達サービスの「入札情報」をひらく。</li>
        <li>「入札（見積）経過調書」の「工事」か「物品」をえらぶ（委託は「物品」のほうに入っています）。</li>
        <li>自治体で「世田谷区」をえらび、年度をえらんで検索する。件名や入札方式でもしぼれます。</li>
      </ol>
      <p class="fig-note">区の案内: ${ext('https://www.city.setagaya.lg.jp/documents/8004/kensakuhouho_1.pdf', '入札結果（入札経過調書）の検索方法（PDF）')}。このサービスの利用規約は内容の複製などを禁じているので、このサイトには取りこんでいません。そのため、清掃や警備のように入札で決めることが多い仕事は、このサイトの数字より実際の契約がずっと多いことがあります。</p>
    </section>
    <section class="block">
      ${h('notes')}
      <ul class="plain">
        <li><b>金額は「契約した額」です。</b>実際に払った額（決算）とはちがいます。</li>
        <li><b>何の期間の額か</b>を、金額のすぐ下に出しています（例: 「1年間ぶんの見込額」「約3年ぶんの契約額」）。1年の見込額と、何年かぶんの総額がならぶことがあるためです。</li>
        <li><b>単価契約</b>の金額は、随意契約（物品・委託）の資料に「発注見込額である」と書かれています。このくらい頼むだろうという見込みで、実際の額ではありません。</li>
        <li><b>見積合せと工事の単価契約</b>は、資料に契約金額がのっていません（${num(ROWS.filter(r => !has(r) && !sold(r)).length)}件）。件数には入れ、金額の合計からはのぞいています。金額がのっていない契約しか無いときは、合計を「0円」とせず「出せません」と書きます。見積合せでは、かわりに落札した見積額を出しています。</li>
        <li><b>${SOLD}</b>（${num(META.sold.n)}件、区に入る額 ${esc(yenLong(META.sold.sum))}）も、随意契約の資料にのっています。区が持っている物（使わなくなった清掃車両、回収した電池など）を、相手に売った契約です。お金は区に入るので、区が払う額の合計には入れず、件数と一覧にだけ入れています。一覧では「${SOLD}」の札を付けています（<a href="${U('find', 'all')}?f=s">一覧を見る</a>）。</li>
        <li><b>年度をまたぐ契約</b>（長期継続契約など）は、結んだ年度に、期間ぜんぶの額でのっています。年度ごとの合計には、そのまま足しています。</li>
        <li><b>年度</b>は、契約日で分けています（4月1日から翌年3月31日まで）。随意契約（工事）だけは、区の年度ごとの一覧にしたがっています。</li>
        <li><b>年度のくらべ</b>では、${LATE_FROM}からしか公表されていない「工事請負契約締結状況」を白ぬきで分けて出しています。</li>
        <li><b>同じ件名の契約</b>でも、頼んだ量・対象の施設・仕事の範囲が同じとは限りません。資料から分かる条件（期間・契約のかたち・決め方・相手）のちがいを、金額といっしょに出しています。</li>
        <li>金額の多い・少ない、落札率の高い・低い、相手が同じ・変わったは、良い・悪いを表すものではありません。</li>
        <li>随意契約にした理由は、工事の資料にだけ書かれています。物品・委託の資料には書かれていません。</li>
        <li>相手が個人のときは、区の資料でも名前が「（個人）」となっています。</li>
      </ul>
    </section>
    <section class="block">
      ${h('words')}
      <dl class="gloss">
        <div><dt>入札</dt><dd>${esc(HOW_LEAD.b)}方法。だれでも参加できる「一般競争入札」、区が指名した会社が参加する「指名競争入札」、値段だけでなく技術なども点数にする「総合評価」があります。</dd></div>
        <div><dt>見積合せ</dt><dd>${esc(HOW_LEAD.m)}方法。随意契約の一種です。</dd></div>
        <div><dt>随意契約</dt><dd>入札をしないで、区が相手をえらんで結ぶ契約。法律（地方自治法施行令 第167条の2）で、できる場合が決められています。</dd></div>
        <div><dt>予定価格・落札率</dt><dd>予定価格は、区があらかじめ見積もった上限の額。落札率は、契約金額を予定価格で割ったものです。</dd></div>
        <div><dt>工（納）期</dt><dd>仕事を終える期限、または品物を納める期限。</dd></div>
        ${['u', 'l', 'g', 'd'].map(f => `<div><dt>${esc(FLAG[f][0])}</dt><dd>${esc(FLAG[f][1])}</dd></div>`).join('')}
        <div><dt>区長部局・教育委員会</dt><dd>区の資料は「経理課取扱い分」と「教育総務課取扱い分」に分かれています。前者を区長部局、後者を教育委員会の契約として出しています。どの課の契約かまでは、資料に書かれていません。</dd></div>
      </dl>
    </section>
    <section class="block">
      ${h('method')}
      <ul class="plain">
        <li>ぜんぶで${num(META.count)}件、契約金額の合計は${esc(yenLong(META.sum))}です（金額がのっている契約の合計。${SOLD}はのぞく）。PDFは${num(zFiles.length + exFiles.length)}本・${num(sum([...zFiles, ...exFiles], s => s.pages))}ページを読みました。</li>
        <li><b>随意契約（物品・委託）:</b> 表の1行を契約1件として取り出しました（${num(z.length)}件）。表の罫線から読んだ行の数と、ページの文字を行ごとに読んで数えた契約の数を、ページごとに突き合わせ、ぜんぶのページで一致しています。原本には合計の欄が無いので、金額の合計での検算はできません。件名の欄は${META.titleLimit}文字までなので、ちょうど${META.titleLimit}文字の件名（${num(ROWS.filter(r => r.f.includes('x')).length)}件）は終わりが切れていることがあり、印をつけています。文字をそのまま取り出せないPDF 3本は、ほかのPDFと同じ字形の番号から文字を復元し（${num(ROWS.filter(r => r.f.includes('r')).length)}件）、原本の画像と見くらべて確かめました。</li>
        ${(META.revisions || []).map(v => `<li><b>区が差しかえた資料:</b> ${esc(v.what)}は、区が${esc(jdate(v.date))}に差しかえた版を読んでいます。${esc(v.text)}前の版で共有された契約のページのリンクは、いまの版の同じ契約にうつるようにしています。</li>`).join('')}
        ${missingOf('all').map(s => `<li><b>読めていない月:</b> 随意契約（物品・委託）の${esc(reiwa(s.fy))}・${esc(s.dept)}取扱い分・${s.month}月。区のページのリンク先が、別の月のファイルになっています。</li>`).join('')}
        <li><b>随意契約（工事）:</b> PDFの表から読み、区が公開しているCSV（オープンデータ）と契約番号ごとに突き合わせました。CSVにある${num(INFO.csv.rows)}件のうち${num(INFO.csv.same)}件が一致、${num(INFO.csv.diff)}件はCSV側の欄が空または別の書き方（PDFのままにしています）。PDFの表からはみ出していた${num(INFO.csv.added)}件と、件名が切れていた${num(INFO.csv.fixed)}件は、CSVで補いました。CSVは令和5年度の一部と教育総務課の多くが公開されていないので、PDFを正としています。</li>
        <li><b>見積合せ:</b> 1ページが1件の「見積経過調書」です。落札者の欄の会社と、業者の一覧で「落札」の印がある会社が同じこと、順位が見積金額の小さい順になっていることを、ぜんぶの調書で確かめました。</li>
        <li><b>工事請負契約締結状況:</b> 契約金額÷予定価格が、原本の落札率（小数第2位まで）と合うことを、ぜんぶの行で確かめました。</li>
        <li><b>目で写したページ:</b> 文字の情報が無い、または文字の対応表が無いPDFは、機械で読めません。ページの画像を目で見て写しました（見積合せ ${num(man('m'))}件、工事請負契約締結状況 ${num(man('n'))}件、随意契約（物品・委託） ${num(man('z'))}件）。写したものにも上の検算をかけ、別に機械のOCRの読みとも突き合わせています。契約のページに「目で写した行」の印が出ます。</li>
        <li><b>原本のページ:</b> 契約のページには、PDFの何ページ目かと、紙面に印刷された頁（PDFのページとちがうことがあります）の両方を出しています。</li>
        <li><b>取りこんでいないもの:</b> 見積経過調書にある落札者の代表者の名前と住所、工事の随意契約の相手方の住所は、このサイトでは使わないので取りこんでいません。</li>
        <li>件名と相手方は、原本の文字のままです。2行に折り返されているものは、つないで1行にしました。</li>
        <li><b>会社のまとめ方:</b> 全角と半角のちがいをそろえ、支店・部署の名前を切りはなして、同じ名前になったものを1つの会社にまとめています（「（株）」「（特非）」などの略し方、区の資料で頭に付く「その他」もそろえます）。どの書き方をまとめたかは、<a href="${U('companies')}">会社</a>のページに一覧で出しています。法人の種類がちがうもの、名前が1文字でもちがうものは、別の相手のままです${META.merged.length ? `（法人の種類が書かれていない${num(META.merged.length)}つの名前だけは、同じ名前の法人が1つしか無いので寄せました）` : ''}。</li>
        <li><b>社名の変更・合併:</b> 名前が変わった会社は、別のページのままにして、たがいにつないでいます。つないでいるのは、会社の公式の発表で、社名の変更・合併・事業の引きつぎと確かめられた組だけです（${num(LINKS.length)}組）。出典は<a href="${U('trend')}?at=t-swap">年度でくらべる</a>のページの一覧にあります。確かめていない組は「相手の名前が別のもの」に入れています。</li>
        <li><b>分野の分け方:</b> ${esc(META.catNote)} それぞれの契約のページに、どの言葉で分けたかを出しています。区が決めた分け方ではありません。</li>
        <li><b>場所・対象の札:</b> 件名・工事箇所（履行場所）・概要に、場所を表す言葉（「小学校」「公園」など）が入っていれば付けます。分野とは別で、1つの契約にいくつ付くこともあります。言葉の一覧は <code>data/places.json</code> にあります。「施設の名前からさがす」の候補は、件名に3回以上出てくる施設の名前を機械的に切り出したものです。</li>
        <li><b>同じ件名の契約:</b> 件名から「令和○年度」などの年度の言葉をのぞき、残りがまったく同じ契約を、年度をまたいでつないでいます（${num(META.series)}種類）。件名が少しでも変わると、つながりません。</li>
        <li>最後にデータを作った日: ${esc(META.built)}</li>
      </ul>
    </section>
    <section class="block">
      ${h('more')}
      <p>区の資料には、仕様（頼んだ仕事の中身や数量）、金額の内わけ、実際に払った額は書かれていません。随意契約の理由も、工事のほかは書かれていません。それぞれの契約のページの下に、確かめる方法と「区に伝える情報」をまとめています。</p>
      <ul class="plain">
        <li><b>問い合わせ先:</b> 財務部 経理課 契約係（電話 03-5432-2145〜2152、ファクシミリ 03-5432-3046）。4つの資料のページに書かれている問い合わせ先です。</li>
        <li><b>開示の請求:</b> 区の${ext('https://www.city.setagaya.lg.jp/02252/online_tetsuzuki/6108.html', '情報公開制度')}では、だれでも行政情報の開示を請求できます（請求は無料、写しは実費）。窓口は総務部 区政情報課 区政情報係（電話 03-5432-2097）。</li>
        <li><b>予算・決算:</b> 事業ごとの予算と、実際に使った額は、区の${ext('https://www.city.setagaya.lg.jp/02022/31209.html', '予算書')}・${ext('https://www.city.setagaya.lg.jp/02003/6217.html', '決算書')}にあります。</li>
      </ul>
    </section>
    <section class="block">
      ${h('source')}
      <p>世田谷区（財務部経理課契約係）の ${KINDS.map(k => `「${ext(k.url, k.name)}」`).join('')}。それぞれの契約のページから、もとのPDFの該当ページをひらけます。</p>
      <details class="twin"><summary>読み取ったPDFの一覧（${num(SRC.length)}件）</summary><div class="table-wrap"><table><thead><tr><th>資料</th><th>件数</th><th>契約金額の合計</th><th>PDF</th></tr></thead><tbody>
      ${SRC.map(s => `<tr><th scope="row">${esc(s.name)}</th><td>${s.missing ? '読めていません' : num(s.n) + '件'}</td><td>${s.missing ? '—' : esc(yenLong(s.sum))}</td><td>${s.missing ? 'リンク先が別の月' : ext(s.url, 'ひらく')}</td></tr>`).join('')}
      </tbody></table></div></details>
    </section>
    <section class="block">
      ${h('design')}
      <p>国内のWebデザインギャラリー3つから1つずつえらび、要素を取り入れています。</p>
      <div class="table-wrap"><table><thead><tr><th>ギャラリー</th><th>参考サイト</th><th>取り入れた要素</th><th>使った場所</th></tr></thead><tbody>
      ${REFS.map(r => `<tr><th scope="row">${esc(r[0])}</th><td>${ext(r[2], r[1])}</td><td>${esc(r[3])}</td><td>${esc(r[4])}</td></tr>`).join('')}
      </tbody></table></div>
      <p class="fig-note">グラフは、色で種類を分けずに、1つの色で大きさだけを表しています。分野は、色ではなく絵と名前で見分けます。途中までの年度はしま模様、あとから公表がはじまった資料の分は白ぬきで区別しています。</p>
    </section>
  </div>`;
}

function pageNotFound() { app.innerHTML = `<div class="page"><p class="empty">ページが見つかりませんでした。<a href="${U('')}">ホームへ</a></p></div>`; }

// ---- ルーター ----
const saveY = () => history.replaceState({ ...history.state, y: Math.round(scrollY) }, '');
let scrollTimer;
window.addEventListener('scroll', () => { clearTimeout(scrollTimer); scrollTimer = setTimeout(saveY, 150); }, { passive: true });
function parse() {
  const [path, query = ''] = location.hash.replace(/^#\/?/, '').split('?');
  const parts = path.split('/').filter(Boolean).map(decodeURIComponent);
  let y = LAST_FULL;
  if (/^(all|r\d+)$/.test(parts[0] || '')) { const k = parts.shift(); y = k === 'all' ? 'all' : 2018 + +k.slice(1); if (y !== 'all' && !YEARS.includes(y)) y = LAST_FULL; }
  return { y, parts, q: new URLSearchParams(query) };
}
// 年度の切りかえ。いまのURL（検索の条件もふくむ）を、年度だけ変えて持っていく。契約のページでは、同じ件名のほかの年度の契約へ進む
let switchOverride = null, switchLabel = '';
function drawYearSwitch() {
  const el = document.getElementById('yearSwitch');
  el.setAttribute('aria-label', switchOverride ? switchLabel : '年度の切りかえ');
  if (switchOverride) { el.innerHTML = switchOverride; return; }
  const rest = location.hash.replace(/^#\/?(all|r\d+)?\/?/, '');
  el.innerHTML = [...YEARS, 'all'].map(y => `<a href="${U(rest, y)}"${y === Y ? ' aria-current="true"' : ''}>${y === 'all' ? 'すべて' : `令和${y - 2018}`}${PARTIAL[y] ? `<small class="part">${partNote(y)}</small>` : y === 'all' ? '' : '<small>年度</small>'}</a>`).join('');
}
function drawChrome(parts) {
  drawYearSwitch();
  const cur = { '': 'home', fields: 'field', field: 'field', companies: 'company', company: 'company', find: 'find', c: 'find', trend: 'trend', about: 'about' }[parts[0] || ''];
  document.querySelectorAll('#siteNav a').forEach(a => {
    a.href = U(a.dataset.nav === 'home' ? '' : { field: 'fields', company: 'companies' }[a.dataset.nav] || a.dataset.nav);
    a.toggleAttribute('aria-current', a.dataset.nav === cur);
  });
  document.querySelector('.brand').href = U('');
}
// ページの中の場所へ進み、キーボードの位置もそこへ移す
function jumpTo(id) {
  const el = document.getElementById(id);
  if (!el) return false;
  if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '-1');
  el.scrollIntoView({ behavior: 'instant', block: 'start' });
  el.focus({ preventScroll: true });
  return true;
}
function route() {
  const { y, parts, q } = parse();
  Y = y;
  switchOverride = null;
  hideTip();
  const [p, arg] = parts;
  if (!p) pageHome();
  else if (p === 'fields') pageFields();
  else if (p === 'field') pageField(arg);
  else if (p === 'companies') pageCompanies(q);
  else if (p === 'company') pageCompany(COMP_BY_SLUG.has(arg) ? arg : encodeURIComponent(arg || ''));
  else if (p === 'find') pageFind(q);
  else if (p === 'c') pageContract(arg);
  else if (p === 'trend') pageTrend();
  else if (p === 'about') pageAbout();
  else pageNotFound();
  drawChrome(parts);
  document.title = (app.querySelector('h1, .sec-head h2')?.textContent.trim().slice(0, 40) || 'ホーム') + ' | せたがや 契約まる見え';
  document.getElementById('siteNav').classList.remove('open');
  document.querySelector('.nav-toggle').setAttribute('aria-expanded', 'false');
  // ?at=○○ があれば、その説明のところへ進む（詳細ページからの「くわしく」など）。戻ってきたときは、見ていた位置にする
  if (!(q.get('at') && history.state?.y == null && jumpTo(q.get('at')))) scrollTo({ top: history.state?.y || 0, behavior: 'instant' });
}
window.addEventListener('hashchange', route);
document.addEventListener('click', e => {
  if (e.target.closest('[data-more]')) showMore();
  const cp = e.target.closest('[data-copy]');
  if (cp) {
    const text = document.getElementById(cp.dataset.copy).textContent, done = ok => { cp.nextElementSibling.textContent = ok ? 'コピーしました' : 'コピーできませんでした。上の文字をえらんでコピーしてください'; };
    navigator.clipboard?.writeText(text).then(() => done(true), () => done(false)) ?? done(false);
  }
  const a = e.target.closest('a[href^="#"]');
  const same = a && a.getAttribute('href') === location.hash && a.getAttribute('href').match(/[?&]at=([\w-]+)/);
  if (same) { e.preventDefault(); jumpTo(same[1]); }   // いまと同じURLの「くわしく」: 読みこみ直さず、その場所へ進む
  if (a && !a.getAttribute('href').startsWith('#/')) { // ページ内の移動（本文へスキップ、#zukan など）。ルーターを通さず、フォーカスも移す
    e.preventDefault();
    jumpTo(a.getAttribute('href').slice(1));
  }
});
document.querySelector('.nav-toggle').addEventListener('click', e => {
  const open = document.getElementById('siteNav').classList.toggle('open');
  e.currentTarget.setAttribute('aria-expanded', String(open));
});
initTips();
route();
