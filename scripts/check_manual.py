#!/usr/bin/env python3
"""目で見て写したページ（data/manual-extra.txt）を、機械のOCR（Vision）の読みと突き合わせる。

  swiftc -O scripts/ocr.swift -o .build/ocr
  for s in 4 5; do OCR_SCALE=$s .build/ocr data/raw/ocr-8000-${s}x <目で写したページのあるPDF>...; done   # 8006 も同じ
  python3 scripts/check_manual.py

OCR は点線の入った金額の欄や小さい字を読みそこねるので、合わない＝写しまちがい、ではない。
合わなかった項目を一覧にするので、その行だけ原本の画像（.build/ocr --png）と見くらべる。
"""
import collections
import difflib
import glob
import json
import os
import re
import unicodedata
from pathlib import Path

BASE = Path(__file__).resolve().parent.parent
nf = lambda s: re.sub(r"\s", "", unicodedata.normalize("NFKC", s or ""))


def main():
    ocr = {}
    for f in glob.glob(str(BASE / "data" / "raw" / "ocr-*" / "*.json")):
        for p in json.load(open(f))["pages"]:
            ocr.setdefault((os.path.basename(f)[:-5] + ".pdf", p["page"]), []).extend(nf(i["t"]) for i in p["items"])
    recs = [r for r in json.load(open(BASE / "data" / "raw" / "extra.json"))["records"] if r.get("manual")]
    stat, weak = collections.Counter(), []
    for r in recs:
        items = ocr.get((r["file"], r["page"]))
        if not items:
            stat["OCRが無いページ"] += 1
            continue
        text, digits = "".join(items), [re.sub(r"\D", "", t) for t in items]
        best = lambda s: max((difflib.SequenceMatcher(None, nf(s), t).ratio() for t in items), default=0)

        def amount(a, who):
            stat["金額"] += 1
            if not any(str(a) in d for d in digits):
                weak.append(("金額", r["file"], r["page"], who, a))

        if r["kind"] == "m":
            for b in r["bids"]:
                stat["会社名"] += 1
                if nf(b["n"]) not in text and best(b["n"]) < 0.72:
                    weak.append(("会社名", r["file"], r["page"], b["n"]))
                for c in b["rounds"]:
                    if c["a"]:
                        amount(c["a"], b["n"])
            stat["件名"] += 1
            if best(r["t"]) < 0.8:
                weak.append(("件名", r["file"], r["page"], r["t"]))
        else:
            amount(r["a"], f"No.{r['row']} 契約金額")
            amount(r["planned"], f"No.{r['row']} 予定価格")
        for k in ("d", "e"):
            y, m, d = r[k].split("-")
            stat["日付"] += 1
            if f"{int(y) - 2018}年{int(m)}月{int(d)}日" not in text:
                weak.append(("日付", r["file"], r["page"], r.get("row"), r[k]))
    print("突き合わせた項目:", dict(stat))
    print("OCRと合わなかった項目:", dict(collections.Counter(w[0] for w in weak)))
    for w in weak:
        print("  ", *w)


if __name__ == "__main__":
    main()
