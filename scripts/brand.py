#!/usr/bin/env python3
"""サイトのアイコン類（favicon・ホーム画面のアイコン・OGP画像）を作る。

    python3 scripts/brand.py

絵はこのファイルの中の SVG / HTML と、site/icons.js の分野の絵で決めていて、
Google Chrome（画面なしで動かす）で PNG に書き出す。作るもの（すべて site/ の下）:

    favicon.svg / favicon.ico        ブラウザのタブ
    apple-touch-icon.png             iPhone の「ホーム画面に追加」（180×180、角は iOS が丸める）
    img/icons/icon-192.png, icon-512.png                    Android などのアイコン
    img/icons/icon-maskable-192.png, icon-maskable-512.png  丸や角丸に切り抜かれる場面用（絵を内がわに寄せてある）
    manifest.webmanifest             アプリとして追加するときの名前・色・アイコンの指定
    ogp.png                          SNS などにリンクを貼ったときの画像（1200×630）

index.html の <head> にある指定（<link rel="icon"> や og:image など）と組で使う。
"""
import json
import re
import struct
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SITE = ROOT / "site"
WORK = ROOT / ".build" / "brand"
BROWSERS = [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
]
SITE_HOST = "keiyaku.civictech-setagaya.org"
NAME = "せたがや 契約まる見え"
SHORT = "契約まる見え"
DESC = "世田谷区の契約を、分野・会社・年度からさがせるようにした非公式の可視化サイトです。"
# 色は site/styles.css の明るい画面のものと同じ
BG, INK, PAPER, ACCENT, SKY, SUN = "#dbe6ec", "#12213a", "#ffffff", "#e2462c", "#86c9ec", "#ffd447"

# しるし: 契約書と朱色の丸（ヘッダーのロゴと同じ絵を、小さくても見えるよう線を太くしたもの）。64×64 の枠に描く。
# ring は丸のふちの色（下地と同じ色にして、書類から切りぬいたように見せる）
def mark(ring: str) -> str:
    return f"""
<path d="M13 6h24l14 14v38H13z" fill="{PAPER}" stroke="{INK}" stroke-width="4" stroke-linejoin="round"/>
<path d="M37 6v14h14M22 28h14M22 37h10" fill="none" stroke="{INK}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
<circle cx="43" cy="45" r="11" fill="{ACCENT}" stroke="{ring}" stroke-width="4"/>
"""


def icon_svg(pad: float, rounded: bool) -> str:
    """紺色の四角にしるしを置いたアイコン。pad はふちからの余白（0〜0.5）、rounded は角を丸めるか"""
    scale = 100 * (1 - 2 * pad) / 64
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100%" height="100%">'
            f'<rect width="100" height="100" rx="{22 if rounded else 0}" fill="{INK}"/>'
            f'<g transform="translate({pad * 100:.3f} {pad * 100:.3f}) scale({scale:.5f})">{mark(INK)}</g></svg>')


def picts() -> dict[str, str]:
    """site/icons.js の分野の絵（64×64）を読む"""
    src = (SITE / "icons.js").read_text(encoding="utf-8")
    return dict(re.findall(r"^  (\w+): `(.*)`,$", src, re.M))


# OGP画像にちらす絵: (分野, 左, 上, 大きさ, かたむき)。ホームの最初の画面と同じ分野をえらんでいる
DECO = [("kyushoku", 902, 44, 168, -6), ("seiso", 760, 54, 104, 8), ("midori", 1082, 196, 96, -4),
        ("system", 936, 232, 150, 5), ("keibi", 842, 300, 88, -8), ("kenko", 1050, 372, 118, 8),
        ("gomi", 910, 420, 104, -5)]


def ogp_html() -> str:
    p = picts()
    deco = "".join(f'<svg class="pict" viewBox="0 0 64 64" style="left:{x}px;top:{y}px;width:{s}px;height:{s}px;transform:rotate({r}deg)">{p[k]}</svg>'
                   for k, x, y, s, r in DECO)
    return f"""<!doctype html><html lang="ja"><meta charset="utf-8"><style>
* {{ margin: 0; box-sizing: border-box; }}
html, body {{ width: 1200px; height: 630px; overflow: hidden; }}
body {{ background: {BG}; color: {INK}; font-family: "Hiragino Maru Gothic ProN", "Hiragino Sans", sans-serif; font-feature-settings: "palt"; position: relative; }}
.brand {{ position: absolute; left: 64px; top: 52px; display: flex; align-items: center; gap: 14px; font-size: 31px; font-weight: 700; letter-spacing: .04em; }}
.brand svg {{ width: 54px; height: 54px; }}
h1 {{ position: absolute; left: 64px; top: 140px; font-size: 71px; font-weight: 700; line-height: 1; letter-spacing: .03em; }}
h1 span {{ display: table; background: {PAPER}; padding: .27em .4em .23em; margin-bottom: .2em; border-radius: 6px; white-space: nowrap; }}
.sub {{ position: absolute; left: 64px; bottom: 50px; font-size: 28px; font-weight: 700; line-height: 1.5; }}
.sub small {{ display: block; font-size: 21px; font-weight: 400; color: #44546b; font-family: "Hiragino Sans", sans-serif; }}
.pict {{ position: absolute; stroke: {INK}; stroke-width: 2.2; stroke-linejoin: round; stroke-linecap: round; fill: none; }}
.pict .a {{ fill: {ACCENT}; }} .pict .b {{ fill: {SKY}; }} .pict .y {{ fill: {SUN}; }} .pict .w {{ fill: {PAPER}; }} .pict .n {{ fill: none; }} .pict .w2 {{ stroke-width: 3.4; }}
</style>
{deco}
<div class="brand"><svg viewBox="0 0 64 64">{mark(BG)}</svg>{NAME}</div>
<h1><span>給食、清掃、システム。</span><span>区は、どの会社と</span><span>いくらで契約している？</span></h1>
<p class="sub">世田谷区の契約を、分野・会社・年度から。<small>非公式サイト｜{SITE_HOST}</small></p>
</html>"""


def browser() -> str:
    for b in BROWSERS:
        if Path(b).exists():
            return b
    sys.exit("Google Chrome が見つかりません（PNG の書き出しに使います）")


def shot(src: Path, out: Path, w: int, h: int, transparent: bool = False) -> None:
    """ページを w×h の PNG に書き出す"""
    out.parent.mkdir(parents=True, exist_ok=True)
    cmd = [browser(), "--headless=new", "--disable-gpu", "--hide-scrollbars", "--force-device-scale-factor=1",
           f"--window-size={w},{h}", f"--screenshot={out}", f"--user-data-dir={WORK / 'profile'}"]
    if transparent:
        cmd.append("--default-background-color=00000000")
    out.unlink(missing_ok=True)
    # Chrome は画像を書いたあとも終わらないことがあるので、画像ができたのを見て止める
    proc = subprocess.Popen(cmd + [src.as_uri()], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        last, end = -1, time.time() + 90
        while time.time() < end and proc.poll() is None:
            size = out.stat().st_size if out.exists() else -1
            if size > 0 and size == last:
                break
            last = size
            time.sleep(0.5)
    finally:
        if proc.poll() is None:
            proc.terminate()
            try:
                proc.wait(timeout=10)
            except subprocess.TimeoutExpired:
                proc.kill()
    if not out.exists():
        sys.exit(f"{out.name}: 書き出せませんでした")
    if png_size(out) != (w, h):
        sys.exit(f"{out.name}: 大きさが {png_size(out)} になりました（{w}×{h} のはず）")


def png_size(p: Path) -> tuple[int, int]:
    b = p.read_bytes()
    return struct.unpack(">II", b[16:24])


def write_ico(out: Path, pngs: list[Path]) -> None:
    """PNG をそのまま入れた .ico を作る（16・32・48）"""
    blobs = [p.read_bytes() for p in pngs]
    head = struct.pack("<HHH", 0, 1, len(blobs))
    offset = 6 + 16 * len(blobs)
    entries = b""
    for p, blob in zip(pngs, blobs):
        w, h = png_size(p)
        entries += struct.pack("<BBBBHHII", w % 256, h % 256, 0, 0, 1, 32, len(blob), offset)
        offset += len(blob)
    out.write_bytes(head + entries + b"".join(blobs))


def main() -> None:
    WORK.mkdir(parents=True, exist_ok=True)
    for old in WORK.glob("icon-*.png"):
        old.unlink()
    icons = SITE / "img" / "icons"

    def render_icon(out: Path, size: int, pad: float, rounded: bool) -> None:
        # Chrome の窓は幅500pxより小さくできず、小さい大きさをじかに書き出すと絵がずれる。512×512 で書き出してから縮める
        big = WORK / f"icon-{pad}-{int(rounded)}.png"
        if not big.exists():
            src = big.with_suffix(".html")
            src.write_text(f'<!doctype html><meta charset="utf-8"><style>html,body{{margin:0;background:transparent;overflow:hidden}}svg{{display:block;width:512px;height:512px}}</style>{icon_svg(pad, rounded)}', encoding="utf-8")
            shot(src, big, 512, 512, transparent=rounded)
        out.parent.mkdir(parents=True, exist_ok=True)
        subprocess.run(["sips", "-z", str(size), str(size), str(big), "--out", str(out)], check=True, capture_output=True)
        if png_size(out) != (size, size):
            sys.exit(f"{out.name}: 大きさが {png_size(out)} になりました（{size}×{size} のはず）")

    # タブのアイコン（角丸・まわりは透明）
    (SITE / "favicon.svg").write_text(icon_svg(0.13, True).replace(' width="100%" height="100%"', "") + "\n", encoding="utf-8")
    small = []
    for s in (16, 32, 48):
        render_icon(WORK / f"fav-{s}.png", s, 0.13, True)
        small.append(WORK / f"fav-{s}.png")
    write_ico(SITE / "favicon.ico", small)
    # ホーム画面のアイコン
    render_icon(SITE / "apple-touch-icon.png", 180, 0.15, False)
    for s in (192, 512):
        render_icon(icons / f"icon-{s}.png", s, 0.13, True)
        render_icon(icons / f"icon-maskable-{s}.png", s, 0.22, False)
    (SITE / "manifest.webmanifest").write_text(json.dumps({
        "name": NAME, "short_name": SHORT, "description": DESC, "lang": "ja",
        "start_url": "./", "scope": "./", "display": "standalone",
        "background_color": INK, "theme_color": BG,
        "icons": [
            {"src": "img/icons/icon-192.png", "sizes": "192x192", "type": "image/png", "purpose": "any"},
            {"src": "img/icons/icon-512.png", "sizes": "512x512", "type": "image/png", "purpose": "any"},
            {"src": "img/icons/icon-maskable-192.png", "sizes": "192x192", "type": "image/png", "purpose": "maskable"},
            {"src": "img/icons/icon-maskable-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable"},
        ],
    }, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    # リンクを貼ったときの画像
    (WORK / "ogp.html").write_text(ogp_html(), encoding="utf-8")
    shot(WORK / "ogp.html", SITE / "ogp.png", 1200, 630)

    for p in [SITE / "favicon.svg", SITE / "favicon.ico", SITE / "apple-touch-icon.png", *sorted(icons.glob("*.png")), SITE / "manifest.webmanifest", SITE / "ogp.png"]:
        print(f"{p.relative_to(SITE)}  {p.stat().st_size:,} bytes" + (f"  {png_size(p)[0]}×{png_size(p)[1]}" if p.suffix == ".png" else ""))


if __name__ == "__main__":
    main()
