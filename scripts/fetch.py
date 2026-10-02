#!/usr/bin/env python3
"""随意契約（物品購入・委託等）のページからPDFのリンクを読み、data/sources.json を作って、まだ無いPDFを data/pdf/8002 に保存する。

ほかの3つの資料（工事の随意契約 8001・見積合せ 8000・工事請負契約 8006）は、data/sources-extra.json にあるURLを
data/pdf/<ページID>/ に保存する（--extra）。新しい月のリンクは、sources-extra.json に手で足す。

  python3 scripts/fetch.py            # 令和5年度（2023年度）以降
  python3 scripts/fetch.py --from 3   # 令和3年度以降

区のサーバーに負担をかけないよう、1本ごとに間をあける。標準ライブラリと curl だけで動く。
"""
import html
import json
import re
import subprocess
import sys
import time
from pathlib import Path

BASE = Path(__file__).resolve().parent.parent
PAGE = "https://www.city.setagaya.lg.jp/02234/8002.html"
UA = "Mozilla/5.0"


def fetch_extra():
    rows = json.loads((BASE / "data" / "sources-extra.json").read_text(encoding="utf-8"))
    new = 0
    for r in rows:
        p = BASE / "data" / "pdf" / str(r["pid"]) / r["file"]
        p.parent.mkdir(parents=True, exist_ok=True)
        if p.exists():
            continue
        subprocess.run(["curl", "-sL", "-A", UA, "-o", str(p), r["url"]], check=True)
        new += 1
        time.sleep(0.4)
    print(f"ほかの資料: リンク {len(rows)} 件、新しく保存 {new} 本", file=sys.stderr)


def main():
    if "--extra" in sys.argv:
        return fetch_extra()
    first = int(sys.argv[sys.argv.index("--from") + 1]) if "--from" in sys.argv else 5
    (BASE / "data" / "raw").mkdir(parents=True, exist_ok=True)
    (BASE / "data" / "pdf" / "8002").mkdir(parents=True, exist_ok=True)
    index = BASE / "data" / "raw" / "index.html"
    subprocess.run(["curl", "-sL", "-A", UA, "-o", str(index), PAGE], check=True)
    body = index.read_text(encoding="utf-8")
    body = body[body.find("ここから本文"):]
    strip = lambda t: html.unescape(re.sub(r"<[^>]+>", "", t)).strip()
    year = dept = None
    rows = []
    for lv, head, href, text in re.findall(r'<h([2-4])[^>]*>(.*?)</h\1>|<a[^>]+href="([^"]+\.pdf)"[^>]*>(.*?)</a>', body, flags=re.S):
        if lv:
            t = strip(head)
            m = re.search(r"令和(\d+)年度", t)
            if m:
                year = int(m.group(1))
            elif "平成" in t:
                year = 1
            elif "取扱" in t:
                dept = "経理課" if "経理" in t else "教育総務課"
            continue
        m = re.match(r"\s*(\d+)月", strip(text))
        if not m or not year or year < first:
            continue
        url = "https://www.city.setagaya.lg.jp" + href if href.startswith("/") else href
        rows.append({"year": year, "dept": dept, "month": int(m.group(1)), "label": strip(text), "url": url, "file": url.rsplit("/", 1)[1]})
    (BASE / "data" / "sources.json").write_text(json.dumps(rows, ensure_ascii=False, indent=1), encoding="utf-8")
    new = 0
    for r in rows:
        p = BASE / "data" / "pdf" / "8002" / r["file"]
        if p.exists():
            continue
        subprocess.run(["curl", "-sL", "-A", UA, "-o", str(p), r["url"]], check=True)
        new += 1
        time.sleep(0.4)
    print(f"リンク {len(rows)} 件、新しく保存 {new} 本", file=sys.stderr)


if __name__ == "__main__":
    main()
