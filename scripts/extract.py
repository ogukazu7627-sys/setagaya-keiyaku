#!/usr/bin/env python3
"""随意契約（物品購入・委託等）のPDF（data/pdf/8002）から、ページごとの見出しと表の行をそのまま取り出して data/raw/pages.json に書く。

pdfplumber が要る。予算データ基盤の仮想環境で動かす:
  ../mirai-gikai-budget-data-input-profile/packages/budget-data/.venv/bin/python scripts/extract.py

ここでは解釈をしない（文字の整形や分類は build.py）。ただし次の2つだけは、文字として読める形に直す。

1. 文字の対応表（ToUnicode）が入っていないPDF
   区のPDFはどれも同じフォント（FUJ2004-Minchotai）で、字形の番号がそのまま入っている。
   対応表つきのPDF（大半）から「字形の番号 → 文字」の表を集め、対応表なしのPDFに当てはめる。
   集めた表のなかで食い違う番号が1つでもあれば止める。当てはめたページには decoded: true を付ける。
2. 文字が図形として描かれているPDF（文字の情報が無い）
   機械では読めないので、目で見て写した data/manual.json を使う。ページには manual: true を付ける。
"""
import collections
import json
import re
import sys
from pathlib import Path

import pdfplumber
from pdfminer.pdfdocument import PDFDocument
from pdfminer.pdfinterp import PDFResourceManager
from pdfminer.pdfpage import PDFPage
from pdfminer.pdfparser import PDFParser
from pdfminer.pdftypes import resolve1

BASE = Path(__file__).resolve().parent.parent
CID = re.compile(r"\(cid:(\d+)\)")
DATE = r"令和\s*\d+年\s*\d+月\s*\d+日"
ROW = re.compile(rf"^\s*{DATE}\s+{DATE}")  # 契約日と工（納）期ではじまる行 ＝ 契約1件（build.py の検算で使う）


def glyph_table(files):
    """対応表つきのPDFから、字形の番号 → 文字 の表を集める。"""
    seen = collections.defaultdict(collections.Counter)
    for f in files:
        with open(f, "rb") as fh:
            doc = PDFDocument(PDFParser(fh))
            rm = PDFResourceManager()
            done = set()
            for page in PDFPage.create_pages(doc):
                fonts = resolve1(resolve1(page.resources).get("Font")) or {}
                for ref in fonts.values():
                    oid = getattr(ref, "objid", None)
                    if oid in done:
                        continue
                    done.add(oid)
                    spec = resolve1(ref)
                    if "FUJ2004" not in str(spec.get("BaseFont")) or "ToUnicode" not in spec:
                        continue
                    um = getattr(rm.get_font(oid, spec), "unicode_map", None)
                    for cid, u in (um.cid2unichr.items() if um else []):
                        seen[cid][u] += 1
    clash = {c: dict(v) for c, v in seen.items() if len(v) > 1}
    if clash:
        sys.exit(f"字形の番号と文字の対応が食い違っています: {clash}")
    return {c: next(iter(v)) for c, v in seen.items()}


def main():
    files = sorted((BASE / "data" / "pdf" / "8002").glob("*.pdf"))
    manual = json.loads((BASE / "data" / "manual.json").read_text(encoding="utf-8"))
    table = glyph_table(files)
    out, report = {}, []

    def decode(s):
        def rp(m):
            c = int(m.group(1))
            if c not in table:
                sys.exit(f"対応表に無い字形の番号: {c}")
            return table[c]
        return CID.sub(rp, s) if s else s

    for f in files:
        pages = []
        with pdfplumber.open(f) as pdf:
            for i, p in enumerate(pdf.pages, 1):
                text = p.extract_text() or ""
                rows = [r for t in p.extract_tables() for r in t]
                page = {"page": i, "head": text.split("\n")[:2], "rows": rows, "nlines": sum(1 for ln in decode(text).split("\n") if ROW.match(ln))}
                if not p.chars:
                    m = manual.get(f.name, {}).get(str(i))
                    if not m:
                        sys.exit(f"{f.name} {i}ページは文字が無く、manual.json にも写しがありません")
                    page.update(head=m["head"], rows=m["rows"], manual=True)
                    report.append(f"{f.name} p{i}: 目で見て写した {len(m['rows']) - 1} 行")
                elif CID.search(text):
                    page["head"] = [decode(h) for h in page["head"]]
                    page["rows"] = [[decode(c) for c in r] for r in rows]
                    page["decoded"] = True
                    report.append(f"{f.name} p{i}: 字形の番号から文字を復元")
                pages.append(page)
        out[f.name] = pages
    (BASE / "data" / "raw" / "pages.json").write_text(json.dumps(out, ensure_ascii=False), encoding="utf-8")
    print(f"{len(files)} 本 / {sum(len(v) for v in out.values())} ページ / 字形の対応表 {len(table)} 文字", file=sys.stderr)
    print("\n".join(report), file=sys.stderr)


if __name__ == "__main__":
    main()
