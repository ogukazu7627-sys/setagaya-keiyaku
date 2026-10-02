#!/usr/bin/env python3
"""随意契約（物品・委託）のほかの3つの資料を読み、data/raw/extra.json に書く。

  k: 随意契約締結状況（工事請負契約）   区のページ 8001。年度ごとの一覧表（理由つき）
  m: 見積合せ結果                       区のページ 8000。1ページが1件の「見積経過調書」
  n: 工事請負契約締結状況               区のページ 8006。入札で決めた工事（予定価格3,000万円以上1億8,000万円未満）

pdfplumber が要る。予算データ基盤の仮想環境で動かす:
  ../mirai-gikai-budget-data-input-profile/packages/budget-data/.venv/bin/python scripts/extract_extra.py

文字の情報が無いページ・文字の対応表が無いページは、機械では読めない。
そのページは data/manual-extra.txt（ページの画像を目で見て写したもの）から入れ、manual の印を付ける。
写しが無いページがあれば止まる。

見積経過調書には、落札者の代表者の名前と住所、工事の随意契約には相手方の住所が書かれているが、
このサイトでは使わないので取り出さない（商号だけを使う）。
"""
import collections
import csv
import io
import json
import re
import sys
import unicodedata
from pathlib import Path

import pdfplumber

BASE = Path(__file__).resolve().parent.parent
DATE = re.compile(r"令和\s*(\d+|元)年\s*(\d+)月\s*(\d+)日")
nfkc = lambda s: unicodedata.normalize("NFKC", s)
flat = lambda s: re.sub(r"\s+", " ", (s or "").replace("\n", "")).strip()
tight = lambda s: re.sub(r"\s+", "", s or "")
CJK = r"[　-ヿ一-鿿＀-￯]"


def unspace(s):
    """均等割り付けで字のあいだに入った空白を取る（英数字どうしのあいだの空白は残す）。"""
    s = flat(s)
    return re.sub(rf"(?<={CJK}) (?={CJK})|(?<={CJK}) (?=\S)|(?<=\S) (?={CJK})", "", s)


def iso(s):
    m = DATE.search(s or "")
    if not m:
        return None
    y = 1 if m.group(1) == "元" else int(m.group(1))
    return f"{2018 + y:04d}-{int(m.group(2)):02d}-{int(m.group(3)):02d}"


def yen(s):
    m = re.search(r"(\d[\d,]*)\s*円?", nfkc(s or "").replace(" ", ""))
    return int(m.group(1).replace(",", "")) if m else None


def readable(page):
    text = page.extract_text() or ""
    return bool(page.chars) and len(re.findall(r"\(cid:", text)) <= 5


def cell_lines(page, cell, gap=None):
    """セルのなかの文字を、行ごとに読む。gap を渡すと、行間がそれより狭い行どうしをつないで、まとまりごとに返す。"""
    if not cell:
        return []
    x0, top, x1, bottom = cell
    lines = collections.defaultdict(list)
    for c in page.chars:
        if x0 - 1 <= (c["x0"] + c["x1"]) / 2 <= x1 + 1 and top - 1 <= (c["top"] + c["bottom"]) / 2 <= bottom + 1:
            lines[round(c["top"])].append(c)
    out, last = [], None
    for k in sorted(lines):
        t = "".join(c["text"] for c in sorted(lines[k], key=lambda c: c["x0"])).replace("(cid:9)", "").strip()
        if not t:
            continue
        if gap is not None and last is not None and k - last <= gap:
            out[-1] += t
        else:
            out.append(t)
        last = k
    return out


# ---- k: 工事の随意契約 ----
START = re.compile(r"世.+随第")
ADDRESS = re.compile(r"^(東京都|北海道|大阪府|京都府|.{2,3}県|.{2,4}区.+(丁目|番))")


def vendor_name(page, cell, merged):
    """相手方の欄から商号だけを取る（住所は使わない）。
    経理課の表は、商号と住所のあいだの行間がひらいている。教育総務課の表は、住所が都道府県ではじまる。"""
    if merged:
        return (cell_lines(page, cell, gap=8.5) or [""])[0]
    name = []
    for ln in cell_lines(page, cell):
        if name and ADDRESS.match(ln):
            break
        name.append(ln)
    return "".join(name)


def parse_kouji(src, pdf):
    """1件は、契約番号（世契○随第N号）ではじまる行から、次の番号の手前まで。ページをまたぐことがある。
    経理課の表は、件名の欄に「件名／工事箇所／工事概要」が1つのセルで入り、
    教育総務課の表は、箇所と概要が別の行（別のセル）になっている。"""
    merged = src["dept"] == "経理課"
    blocks = []
    for pi, page in enumerate(pdf.pages, 1):
        head = (page.extract_text() or "").split("\n")[0]
        started = False  # このページで、もう契約番号の行が出たか
        for tb in page.find_tables():
            texts = tb.extract()
            for row, text in zip(tb.rows, texts):
                if len(text) < 5 or "契約番号" in (text[0] or ""):
                    continue
                text = [(c or "").replace("(cid:9)", "") for c in text[:5]]
                if START.match(tight(text[0])):
                    started = True
                    blocks.append({"page": pi, "head": head, "cols": [[] for _ in range(5)], "vendor": vendor_name(page, row.cells[2], merged)})
                if not blocks:
                    continue
                if not started and sum(len(c) for c in blocks[-1]["cols"][1]) >= 3:
                    continue  # 前のページの1件はもうそろっている。ページの頭にはみ出した切れはしは使わない
                for i, c in enumerate(text):
                    if c.strip():
                        blocks[-1]["cols"][i].append([x.strip() for x in c.split("\n") if x.strip()])
    out = []
    for b in blocks:
        c0 = [x for cell in b["cols"][0] for x in cell]
        cells1 = b["cols"][1]
        lines1 = [x for cell in cells1 for x in cell]
        if merged or len(cells1) < 3:
            title, place, outline = ("".join(lines1[:-2]), lines1[-2], lines1[-1]) if len(lines1) >= 3 else ("".join(lines1), "", "")
        else:
            title, place, outline = "".join(cells1[0]), "".join(cells1[1]), "".join(x for cell in cells1[2:] for x in cell)
        c3 = [x for cell in b["cols"][3] for x in cell]
        amount_text = c3[0] if c3 else ""
        dates = [iso(x) for x in c3 if iso(x)]
        out.append({
            "kind": "k", "file": src["file"], "page": b["page"], "row": len([o for o in out if o["page"] == b["page"]]) + 1,
            "no": c0[0], "type": c0[-1] if len(c0) > 1 else "", "t": title, "place": place, "outline": outline, "v": b["vendor"],
            "a": yen(amount_text) if "単価" not in amount_text else None, "atext": amount_text,
            "d": dates[0] if dates else None, "e": dates[-1] if dates else None,
            "reason": "".join(x for cell in b["cols"][4] for x in cell), "dept": src["dept"], "head": b["head"], "year": src["year"],
        })
    return out


def kouji_csv(path):
    """オープンデータのCSV。1件が3〜4行で、欄ごとに上から「番号／種別」「件名／箇所／概要」「商号／住所」「金額／開始／終了」。
    PDFから読んだ結果との突き合わせに使う。"""
    rows = list(csv.reader(io.StringIO(path.read_text(encoding="cp932", errors="replace"), newline="")))
    head = next(r for r in rows if r and "契約番号" in r[0])
    cols = [i for i, c in enumerate(head) if c.strip()][:5]
    starts = [i for i, r in enumerate(rows) if r and re.match(r"世.+随第", r[0].strip())]
    out = []
    for a, b in zip(starts, starts[1:] + [len(rows)]):
        col = [[(r + [""] * 12)[c].strip() for r in rows[a:b] if (r + [""] * 12)[c].strip()] for c in cols]
        pad = lambda xs, n: (xs + [""] * n)[:n]
        no, typ = pad(col[0], 2)
        t, place, outline = pad(col[1], 3)
        amount, start, end = pad(col[3], 3)
        out.append({"no": no, "type": typ, "t": t, "place": place, "outline": outline, "v": pad(col[2], 1)[0], "atext": amount, "d": iso(start), "e": iso(end), "reason": "".join(col[4])})
    return out


# ---- m: 見積経過調書 ----
ROUNDS = (4, 18, 32)  # 第1回・第2回・第3回の「順位」の列


def parse_mitsumori(src, page, pi):
    tables = page.extract_tables()
    if not tables:
        return None
    rows = tables[0]
    val = {}
    bids, in_bids, first_no = [], False, None
    for r in rows:
        cells = [(i, c) for i, c in enumerate(r) if c not in (None, "")]
        if not cells:
            continue
        label = tight(cells[0][1])
        if in_bids:
            if cells[0][0] != 0 or not re.fullmatch(r"\d+", tight(cells[0][1])):
                continue
            name = flat("".join((r[1] or "").split("\n"))) if len(r) > 1 else ""
            if not name:
                continue
            if first_no is None:
                first_no = int(tight(cells[0][1]))
            b = {"n": name, "rounds": []}
            for base in ROUNDS:
                seg = r[base:base + 14]
                rank = tight(seg[0] or "")
                digits = "".join(tight(c or "") for c in seg[1:] if re.fullmatch(r"\d", tight(c or "")))
                note = "".join(tight(c or "") for c in seg[1:] if c and not re.fullmatch(r"\d*", tight(c)))
                if rank or digits or note:
                    b["rounds"].append({"r": int(rank) if rank.isdigit() else None, "a": int(digits) if digits else None, "s": note})
            bids.append(b)
            continue
        if label.startswith("見積経過調書") or label.startswith("入札経過調書"):
            lines = cells[0][1].split("\n")
            val["doc"] = tight(lines[0])
            val["no"] = tight(lines[1]) if len(lines) > 1 else ""
        elif label in ("見積日時", "入札日時", "開札日時"):
            val["est"] = flat(cells[1][1]) if len(cells) > 1 else ""
        elif label == "件名":
            val["t"] = flat("".join(cells[1][1].split("\n"))) if len(cells) > 1 else ""
        elif label == "履行場所":
            val["place"] = flat("".join(cells[1][1].split("\n"))) if len(cells) > 1 else ""
        elif label.startswith("工事種別"):
            val["outline"] = flat("".join(cells[1][1].split("\n"))) if len(cells) > 1 else ""
        elif label == "契約日":
            val["d"] = iso(cells[1][1]) if len(cells) > 1 else None
            val["e"] = iso(cells[3][1]) if len(cells) > 3 else None
        elif label == "契約金額":
            val["atext"] = flat(cells[1][1]) if len(cells) > 1 else ""
            val["planned"] = flat(cells[3][1]) if len(cells) > 3 else ""
        elif label == "落札者":
            val["winner_raw"] = cells[2][1].split("\n")[0] if len(cells) > 2 else ""
        elif label == "業者名":
            in_bids = True
    if "t" not in val:
        return None
    text = page.extract_text() or ""
    val["first"] = first_no
    won = [b for b in bids if any(x["s"].startswith("落札") for x in b["rounds"])]
    win = next((x["a"] for b in won for x in b["rounds"] if x["s"].startswith("落札")), None)
    atext = val.get("atext", "")
    return {
        "kind": "m", "file": src["file"], "page": pi, "row": 1, "no": val.get("no", ""), "doc": val.get("doc", ""),
        "t": val["t"], "place": val.get("place", ""), "outline": val.get("outline", ""),
        "v": won[0]["n"] if won else "", "winner_ok": (not won) or tight(won[0]["n"]) in tight(val.get("winner_raw", "")),
        "a": yen(atext) if re.search(r"\d", atext) else None, "atext": atext, "planned": val.get("planned", ""),
        "d": val.get("d"), "e": val.get("e"), "est": iso(val.get("est", "")), "win": win, "bids": bids, "dept": src.get("dept") or "経理課",
        "first": first_no, "fucho": "完全不調" in text, "note": "",
    }


# ---- n: 工事請負契約締結状況（入札） ----
def parse_nyusatsu(src, page, pi):
    out = []
    text = page.extract_text() or ""
    head = flat(" ".join(text.split("\n")[:3]))
    for tb in page.extract_tables():
        for r in tb:
            if len(r) < 7 or not r[0] or not re.fullmatch(r"\d+", tight(r[0])):
                continue
            nums = [tight(nfkc(x)) for x in (r[2] or "").split("\n")]
            amount = yen(nums[0]) if nums else None
            planned = yen(nums[1].strip("()")) if len(nums) > 1 else None
            rate = re.sub(r"[^\d.]", "", nums[2]) if len(nums) > 2 else ""
            dates = [iso(x) for x in (r[4] or "").split("\n") if iso(x)]
            out.append({
                "kind": "n", "file": src["file"], "page": pi, "row": int(tight(r[0])), "t": flat("".join((r[1] or "").split("\n"))),
                "v": flat("".join(x for x in (r[3] or "").split("\n") if not x.strip().startswith(("（", "(")))),
                "a": amount, "planned": planned, "rate": float(rate) if rate else None,
                "d": dates[0] if dates else None, "e": dates[-1] if dates else None,
                "outline": unspace("".join((r[5] or "").split("\n"))), "method": flat("".join((([c for c in r[6:] if c and c.strip()] or [""])[-1]).split("\n"))), "head": head, "dept": "経理課",
            })
    return out


def rdate(s):
    """R5-04-03 → 2023-04-03"""
    m = re.fullmatch(r"R(\d+)-(\d\d)-(\d\d)", s.strip())
    return f"{2018 + int(m.group(1)):04d}-{m.group(2)}-{m.group(3)}"


def load_manual():
    """data/manual-extra.txt（目で見て写したページ）を読む。書き方はファイルの先頭にある。"""
    path = BASE / "data" / "manual-extra.txt"
    blocks, cur = [], None
    for ln in path.read_text(encoding="utf-8").split("\n") if path.exists() else []:
        if ln.startswith("@"):
            cur = {"key": ln[1:].strip(), "f": {}, "b": [[], [], []]}
            blocks.append(cur)
        elif cur is not None and "=" in ln and not ln.startswith("#"):
            k, v = ln.split("=", 1)
            if k in ("b", "b2", "b3"):
                cur["b"][{"b": 0, "b2": 1, "b3": 2}[k]].append(v.split("|"))
            else:
                cur["f"][k] = v
    out = collections.defaultdict(list)
    for blk in blocks:
        f, key = blk["f"], blk["key"]
        bids = []
        for name, rank, amount, *status in blk["b"][0]:
            bids.append({"n": name.replace("\u3000", " "), "rounds": [{"r": int(rank) if rank else None, "a": int(amount) if amount else None, "s": status[0] if status else ""}]})
        if "cont" in f:  # 前のページの調書のつづき（業者の一覧だけ）
            out[f["cont"]][-1]["bids"] += bids
            out[key] = out.get(key, [])
            continue
        fn = key.split("#")[0]
        if fn.startswith("kouzizisseki"):
            out[key].append({
                "row": int(f["row"]), "t": f["t"], "v": f["v"].replace("\u3000", " "), "a": int(f["a"]), "planned": int(f["p"]), "rate": float(f["rate"]),
                "d": rdate(f["d"]), "e": rdate(f["e"]), "outline": f["outline"], "method": f["method"], "head": f.get("month", ""),
            })
            continue
        outline = f["t"] if f.get("outline") == "=" else f.get("outline", "")
        won = [x for x in bids if x["rounds"][0]["s"] == "落札"]
        if won and won[0]["n"] != f["v"].replace("\u3000", " "):
            sys.exit(f"目で写したページの落札者が、業者の一覧と合いません: {key}")
        atext = f["a"]
        out[key].append({
            "row": 1, "no": f["no"], "doc": f.get("doc", "見積経過調書【電子入札】"), "t": f["t"], "place": f.get("place", ""), "outline": outline,
            "v": f["v"].replace("\u3000", " "), "a": int(atext) if atext.isdigit() else None, "atext": atext if not atext.isdigit() else f"{int(atext):,} 円",
            "planned": f.get("planned", "－"), "d": rdate(f["d"]), "e": rdate(f["e"]), "est": rdate(f["est"]),
            "win": won[0]["rounds"][0]["a"] if won else None, "bids": bids, "note": f.get("note", ""),
        })
    return out


def main():
    sources = json.loads((BASE / "data" / "sources-extra.json").read_text(encoding="utf-8"))
    manual = load_manual()
    recs, pages_info, need, report = [], [], [], []
    csvs = {}
    for s in sources:
        path = BASE / "data" / "pdf" / str(s["pid"]) / s["file"]
        if s["file"].endswith(".csv"):
            csvs[(s["year"], s["dept"])] = kouji_csv(path)
            continue
        kind = {8001: "k", 8000: "m", 8006: "n"}[s["pid"]]
        with pdfplumber.open(path) as pdf:
            if kind == "k":
                got = parse_kouji(s, pdf)
                recs += got
                pages_info.append({"file": s["file"], "pid": s["pid"], "pages": len(pdf.pages), "n": len(got)})
                continue
            n = 0
            for pi, page in enumerate(pdf.pages, 1):
                key = f"{s['file']}#{pi}"
                if readable(page):
                    got = [parse_mitsumori(s, page, pi)] if kind == "m" else parse_nyusatsu(s, page, pi)
                    got = [g for g in got if g]
                    if not got and kind == "m":
                        report.append(f"件名が読めないページ: {key}")
                elif key in manual:
                    got = [dict(g, kind=kind, file=s["file"], page=pi, manual=True, dept="経理課") for g in manual[key]]
                else:
                    need.append(key)
                    got = []
                if kind == "m" and got and got[0].get("first", 1) not in (1, None) and recs and recs[-1]["kind"] == "m" and recs[-1]["no"] == got[0]["no"]:
                    recs[-1]["bids"] += got[0]["bids"]  # 業者が21社より多い調書の、つづきのページ
                    continue
                recs += got
                n += len(got)
            pages_info.append({"file": s["file"], "pid": s["pid"], "pages": len(pdf.pages), "n": n})

    # 工事の随意契約: PDFから読んだ結果を、区のCSV（オープンデータ）と突き合わせる。
    # CSVは古いままの年度があるので（令和5年度は18件、PDFは30件）、PDFを正とする。
    # ただし、PDFの表の外にはみ出していて読めなかった行はCSVから入れ、PDFのセルで切れている件名はCSVの件名にする。
    by_no = collections.defaultdict(dict)
    for r in recs:
        if r["kind"] == "k":
            by_no[(r["year"], r["dept"])][tight(nfkc(r["no"]))] = r
    csv_sum = {"rows": 0, "same": 0, "diff": 0, "added": 0, "fixed": 0}
    for key, rows in csvs.items():
        ok = bad = miss = fixed = 0
        src = next(s for s in sources if s["pid"] == 8001 and s["file"].endswith(".pdf") and s["year"] == key[0] and s["dept"] == key[1])
        for c in rows:
            r = by_no[key].get(tight(nfkc(c["no"])))
            if not r:
                miss += 1
                with pdfplumber.open(BASE / "data" / "pdf" / "8001" / src["file"]) as pdf:
                    page = next((i for i, p in enumerate(pdf.pages, 1) if tight(nfkc(c["no"])) in tight(nfkc(p.extract_text() or ""))), None)
                if page is None:
                    report.append(f"CSVにあってPDFに無い（入れていない）: {key} {c['no']} {c['t'][:20]}")
                    continue
                atext = c["atext"]
                recs.append({"kind": "k", "file": src["file"], "page": page, "row": 90 + miss, "no": c["no"], "type": c["type"], "t": c["t"], "place": c["place"], "outline": c["outline"], "v": c["v"],
                             "a": yen(atext) if "単価" not in atext else None, "atext": atext, "d": c["d"], "e": c["e"], "reason": c["reason"], "dept": key[1], "year": key[0], "fromcsv": True})
                report.append(f"PDFの表からはみ出していた行をCSVから入れた: {key} {c['no']} {c['t'][:24]}（PDF {page}ページ）")
                continue
            if len(tight(nfkc(c["t"]))) > len(tight(nfkc(r["t"]))) and tight(nfkc(c["t"])).startswith(tight(nfkc(r["t"]))):
                report.append(f"PDFで切れていた件名をCSVの件名にした: {key} {c['no']} 「{r['t'][-12:]}」→「{c['t'][-14:]}」")
                r["t"], r["fixed"], fixed = c["t"], True, fixed + 1
            diff = [f for f in ("t", "v", "place", "outline", "d", "e", "atext") if tight(nfkc(str(r[f] or ""))) != tight(nfkc(str(c[f] or "")))]
            ok += not diff
            if diff:
                bad += 1
                report.append(f"CSVとちがう（PDFのまま）: {key} {c['no']} " + " / ".join(f"{f}: PDF「{r[f]}」 CSV「{c[f]}」" for f in diff))
        for k2, v2 in (("rows", len(rows)), ("same", ok), ("diff", bad), ("added", miss), ("fixed", fixed)):
            csv_sum[k2] += v2
        report.append(f"工事の随意契約 令和{key[0]}年度 {key[1]}: CSV {len(rows)} 件のうち一致 {ok}、ちがい {bad}、CSVから入れた {miss}（PDFから読めたのは {len(by_no[key])} 件）")

    (BASE / "data" / "raw" / "extra.json").write_text(json.dumps({"records": recs, "files": pages_info, "csv": csv_sum}, ensure_ascii=False), encoding="utf-8")
    for r in recs:  # どの項目も空でないことを確かめる
        need_f = {"k": ("no", "type", "t", "place", "outline", "v", "d", "e", "reason"), "m": ("no", "t", "d", "e", "est"), "n": ("t", "v", "a", "planned", "rate", "d", "e", "method")}[r["kind"]]
        empty = [f for f in need_f if not r.get(f)]
        if empty:
            report.append(f"空の項目がある: {r['file']} p{r['page']} {empty}")
        if r["kind"] == "n" and abs(int(r["a"] / r["planned"] * 10000) / 100 - r["rate"]) > 0.0101:
            report.append(f"落札率が、契約金額÷予定価格と合わない: {r['file']} p{r['page']} No.{r['row']}")
        if r["kind"] == "m" and not r.get("fucho"):
            won = [b for b in r["bids"] if any(x["s"].startswith("落札") for x in b["rounds"])]
            first = sorted((b["rounds"][0]["a"], b["rounds"][0]["r"]) for b in r["bids"] if b["rounds"] and b["rounds"][0]["a"])
            if len(won) != 1 or not r.get("winner_ok", True) or [x[1] for x in first] != sorted(x[1] for x in first):
                report.append(f"見積の順位か落札者が合わない: {r['file']} p{r['page']}")
    c = collections.Counter(r["kind"] for r in recs)
    print(f"k 工事の随意契約 {c['k']} 件 / m 見積合せ {c['m']} 件 / n 入札の工事 {c['n']} 件", file=sys.stderr)
    print("\n".join(report), file=sys.stderr)
    if need:
        sys.exit(f"目で写す必要があるページ {len(need)}: " + " ".join(need))


if __name__ == "__main__":
    main()
