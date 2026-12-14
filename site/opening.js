// オープニング（約5秒）: このサイトで何が見られるかを、3つの手順で見せる。
// - 自動で出すのは、ホームを開いたときだけ。同じタブでは1回だけ（個別ページへの直リンクや、読み込み直しでは出さない）
// - 「動きを減らす」設定の人には、自動では出さない
// - 出ているあいだはスクロールを止める。「スキップ」・Esc でいつでも閉じられる
// - フッターの「オープニングをもう一度見る」で、いつでも見直せる
// - URL の末尾に ?opening=1 を付けると、いつでも出る（確認用）
(function () {
  var root = document.documentElement, KEY = "keiyaku-opening";
  var SHOW_MS = 4500, LEAVE_MS = 550;
  var home = /^(#\/?((r\d+|all)\/?)?)?$/.test(location.hash);
  var force = /[?&]opening=1(&|$)/.test(location.search);
  var calm = !!window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  var seen = false;
  try { seen = sessionStorage.getItem(KEY) === "1"; } catch (e) { /* 保存できない環境では毎回出る */ }

  var playing = false, timer = 0, leave = 0, behind = [], back = null;
  function screen() { return document.getElementById("opening"); }
  // うしろのページへ Tab キーで入れないようにする
  function hold() {
    var el = screen();
    if (!el || !playing) return;
    behind = [].slice.call(document.body.children).filter(function (n) { return n !== el && n.tagName !== "SCRIPT"; });
    behind.forEach(function (n) { n.inert = true; });
  }
  function play(from) {
    if (playing) return;
    playing = true;
    back = from || null;
    clearTimeout(leave);
    root.classList.remove("opening", "opening-leave");
    void root.offsetWidth;   // いったん消してから出す（動きを最初から始める）
    root.classList.add("opening");
    try { sessionStorage.setItem(KEY, "1"); } catch (e) { /* 同上 */ }
    timer = setTimeout(finish, SHOW_MS);
    document.addEventListener("keydown", onKey);
    if (document.body) hold();
  }
  function finish() {
    if (!playing) return;
    playing = false;
    clearTimeout(timer);
    document.removeEventListener("keydown", onKey);
    root.classList.add("opening-leave");
    behind.forEach(function (n) { n.inert = false; });
    behind = [];
    if (back && back.focus) back.focus({ preventScroll: true });
    leave = setTimeout(function () { root.classList.remove("opening", "opening-leave"); }, LEAVE_MS);
  }
  function onKey(e) { if (e.key === "Escape") finish(); }

  if (force || (home && !seen && !calm)) play();
  document.addEventListener("DOMContentLoaded", function () {
    if (!screen()) { finish(); return; }
    hold();
  });
  document.addEventListener("click", function (e) {
    var t = e.target && e.target.closest ? e.target.closest("[data-opening]") : null;
    if (!t) return;
    if (t.getAttribute("data-opening") === "skip") finish(); else play(t);
  });
})();
