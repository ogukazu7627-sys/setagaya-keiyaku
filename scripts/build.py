#!/usr/bin/env python3
"""data/raw/pages.json（extract.py の出力）から、サイト用のデータ site/data/*.json を作る。

  python3 scripts/build.py            # 作る
  python3 scripts/build.py --report   # 作って、検算と集計を表示する

標準ライブラリだけで動く。やっていること:
  1. 表の1行を契約1件にする（日付は西暦に、金額は整数に。件名と相手方は原本の文字のまま、折り返しだけつなぐ）
  2. 契約の相手方を「会社」にまとめる（支店・部署名を切り分け、全角と半角のちがいをそろえる）
  3. 件名に入っている言葉で分野に分ける（data/categories.json の順に、最初に当たった分野）
  4. 年度の言葉を取りのぞいた件名が同じ契約を「同じ件名の契約」としてつなぐ
"""
import collections
import datetime
import json
import re
import sys
import unicodedata
from pathlib import Path

BASE = Path(__file__).resolve().parent.parent
OUT = BASE / "site" / "data"
PAGE_URL = "https://www.city.setagaya.lg.jp/02234/8002.html"
DATE = re.compile(r"令和\s*(\d+)年\s*(\d+)月\s*(\d+)日")
TITLE_LIMIT = 64  # 原本の件名欄に入る文字数の上限（これちょうどの件名は途切れていることがある）
FAC_SUFFIX = "小学校|中学校|保育園|幼稚園|児童館|図書館|公園|緑道|地区会館|区民センター|区民会館|区民集会所|総合支所|まちづくりセンター|出張所|福祉作業所|福祉園|清掃事務所|複合施設|体育館|民家園|アパート"
FAC = re.compile(rf"([一-龥々ヶケぁ-んァ-ヴー]{{1,10}}?)({FAC_SUFFIX})")
FAC_CUT = re.compile(r"^.*(区立|区営|年度|及び|並びに|および|ならびに|ほか|における|に係る|に伴う|に関する|旧|の)")
FAC_ONE = {"桜", "砧", "旭"}  # 1文字の名前の学校（桜小学校、砧小学校・砧中学校、旭小学校）


def facilities(recs):
    """件名に出てくる施設の名前（○○小学校、○○公園 など）を数える。ホームの「施設の名前からさがす」の候補に使う。
    機械的な切り出しなので、3件以上の契約に出てくる名前だけを候補にする。"""
    count = collections.Counter()
    for r in recs:
        seen = set()
        for m in FAC.finditer(nfkc(r["t"])):
            head = FAC_CUT.sub("", m.group(1))
            if not head or len(head) > 8 or head[-1] in "区校立園館" or (len(head) == 1 and head not in FAC_ONE) or re.search(r"地域|管内|土木|等$|ひろば$", head):
                continue
            seen.add(head + m.group(2))
        count.update(seen)
    return [[n, c] for n, c in count.most_common() if c >= 3]

LEGAL = [
    "株式会社", "有限会社", "合同会社", "合資会社", "合名会社", "一般社団法人", "公益社団法人", "一般財団法人", "公益財団法人",
    "認定特定非営利活動法人", "特定非営利活動法人", "社会福祉法人", "社会医療法人", "医療法人社団", "医療法人財団", "医療法人",
    "学校法人", "宗教法人", "地方独立行政法人", "独立行政法人", "国立大学法人", "公立大学法人", "税理士法人", "弁護士法人",
    "有限責任監査法人", "監査法人", "社会保険労務士法人", "司法書士法人", "行政書士法人", "NPO法人", "協同組合", "生活協同組合",
]
ABBR = {"(株)": "株式会社", "(有)": "有限会社", "(財)": "財団法人", "(社)": "社団法人", "(福)": "社会福祉法人", "㈱": "株式会社", "㈲": "有限会社",
        "(特非)": "特定非営利活動法人", "(医)": "医療法人", "(一社)": "一般社団法人", "(一財)": "一般財団法人", "(公社)": "公益社団法人", "(公財)": "公益財団法人", "(学)": "学校法人"}
AFTER = re.compile(r"^(.+?株式会社)(.+)$")  # 「○○株式会社△△部」: うしろに「株式会社」がつく社名は、そこで終わる
BRANCH = re.compile(r"^(.+?株式会社)(.*(?:支店|支社|営業所|本社|事業部|事業所|本部|営業部|支部|オフィス|本店))$")
KOJIN, BLANK = "(個人)", ""

nfkc = lambda s: unicodedata.normalize("NFKC", s)
squash = lambda s: re.sub(r"\s+", " ", s.replace("\n", "")).strip()


def iso(s):
    y, m, d = map(int, DATE.fullmatch(s.strip()).groups())
    return datetime.date(2018 + y, m, d)


def fiscal(d):
    """西暦の年度（4月はじまり）。"""
    return d.year if d.month >= 4 else d.year - 1


def sold(title):
    """区が持っている物を売った契約か（「清掃車両の売却」など）。お金は区に入るので、区が払う額の合計には入れない。
    「〜の処理委託及び売払代金徴収事務委託」のような、区がお金を払う委託はのぞく。"""
    return bool(re.search(r"売却|売払|払下げ|払い下げ", title)) and "委託" not in title


def company_of(vendor):
    """相手方の表記 → (会社としてまとめる名前, 支店・部署名)。"""
    k = nfkc(vendor)
    for a, b in ABBR.items():
        k = k.replace(a, b)
    for lg in LEGAL:  # 原本に「株式会社株式会社」と重なっている行がある
        k = k.replace(lg + lg, lg).replace(lg + " " + lg, lg)
    if k.startswith("その他") and len(k) > 3:  # 区の資料で、法人の種類が「その他」とされている相手
        k = k[3:].strip()
    parts = k.split(" ")
    if parts[0] in LEGAL and len(parts) > 1:  # 「一般社団法人 世田谷薬剤師会」
        parts = [parts[0] + parts[1]] + parts[2:]
    base, branch = parts[0], " ".join(parts[1:])
    m = AFTER.match(base)
    if m and not base.startswith(tuple(LEGAL)):  # 「○○株式会社東京支店」「○○株式会社△△事業本部…」（空白なし）
        base, branch = m.group(1), (m.group(2) + " " + branch).strip()
    return base, branch


def core_of(name):
    for lg in sorted(LEGAL, key=len, reverse=True):
        name = name.replace(lg, "")
    return name


def series_key(title):
    """年度の言葉を取りのぞいた件名。年度をまたいで同じ件名の契約をつなぐために使う。"""
    k = nfkc(title)
    k = re.sub(r"[(（]?令和\s*\d+\s*年度?(?:作業分|改修分|実施分|用|分)?[)）]?", "", k)
    k = re.sub(r"20\d\d年度?", "", k)
    k = re.sub(r"R\d+年度", "", k)
    k = re.sub(r"\(\)", "", k)
    return re.sub(r"\s+", "", k)


class Classifier:
    def __init__(self, conf):
        self.cats = [c for c in conf["categories"] if not c.get("bySource")]
        self.other = conf["other"]["id"]
        for c in self.cats:
            c["_re"] = [(w, self._pattern(w)) for w in c["words"]]

    @staticmethod
    def _pattern(w):
        if re.fullmatch(r"[A-Za-z0-9\-]+", w):  # 英字の言葉は、ほかの英字にくっついていないときだけ（PCB を PC としない）
            return re.compile(r"(?<![A-Za-z])" + re.escape(w) + r"(?![A-Za-z])", re.I)
        return re.compile(re.escape(w))

    def __call__(self, title):
        t = re.sub(r"[‐‑–—−ｰ]", "-", nfkc(title))
        for c in self.cats:
            if any(s in t for s in c.get("skip", [])):
                continue
            for w, pat in c["_re"]:
                if pat.search(t):
                    return c["id"], w
        return self.other, ""


def main():
    report = "--report" in sys.argv
    pages = json.loads((BASE / "data" / "raw" / "pages.json").read_text(encoding="utf-8"))
    sources = json.loads((BASE / "data" / "sources.json").read_text(encoding="utf-8"))
    conf = json.loads((BASE / "data" / "categories.json").read_text(encoding="utf-8"))
    classify = Classifier(conf)

    # ---- 1. 行 → 契約 ----
    recs, src_out, used, missing, checks = [], [], {}, [], []
    for s in sorted(sources, key=lambda s: (s["year"], s["dept"], (s["month"] - 4) % 12)):
        fy = 2018 + s["year"]
        entry = {"fy": fy, "dept": s["dept"], "month": s["month"], "url": s["url"], "file": s["file"]}
        if s["file"] in used and used[s["file"]] != (fy, s["dept"], s["month"]):
            # 区のページのリンク先が、別の月のファイルになっている
            entry.update(missing=True, n=0, sum=0)
        else:
            used[s["file"]] = (fy, s["dept"], s["month"])
        src_out.append(entry)

    # 同じファイルが2つの月から指されているとき、中身の契約日と合うほうを正とする
    for fn, pgs in pages.items():
        owners = [e for e in src_out if e["file"] == fn]
        first = next((r[0] for p in pgs for r in p["rows"][1:] if r and r[0]), None)
        if len(owners) > 1 and first:
            d = iso(first)
            for e in owners:
                ok = (e["fy"], e["month"]) == (fiscal(d), d.month)
                e["missing"] = not ok
                if not ok:
                    missing.append(e)
                    e.update(n=0, sum=0)
                else:
                    e.pop("missing", None)

    for si, e in enumerate(src_out):
        if e.get("missing"):
            continue
        n = total = 0
        for p in pages[e["file"]]:
            head = squash(" ".join(p["head"][1:2]))
            sect = "教育委員会" if "教育委員会" in head else "区長部局"
            m = re.search(r"予定価格\s*([\d,]+)円以上", head)
            floor = int(m.group(1).replace(",", "")) if m else None
            m = re.search(r"(\d+)\s*頁\s*$", head)
            printed = int(m.group(1)) if m else None  # 紙面の右上に印刷された頁（PDFのページ番号とはちがう）
            rows = [r for r in p["rows"][1:] if any(c and c.strip() for c in r)]
            checks.append((e["file"], p["page"], len(rows), p))
            for ri, r in enumerate(rows, 1):
                d, end = iso(r[0]), iso(r[1])
                title, vendor = squash(r[2] or ""), squash(r[3] or "")
                amount = int(r[4].replace(",", "").strip())
                if fiscal(d) != e["fy"]:
                    sys.exit(f"契約日の年度が掲載年度と合いません: {e['file']} p{p['page']} {r}")
                flags = ""
                t = nfkc(title)
                flags += "u" if "単価契約" in t else ""
                flags += "l" if "長期継続契約" in t else ""
                flags += "g" if "概算契約" in t else ""
                flags += "d" if "債務負担行為" in t else ""
                flags += "y" if (end - d).days > 366 else ""
                flags += "x" if len(title) >= TITLE_LIMIT else ""
                flags += "m" if p.get("manual") else ""
                flags += "r" if p.get("decoded") else ""
                flags += "s" if sold(t) else ""
                recs.append({
                    "id": f"{Path(e['file']).stem}-{p['page']}-{ri}", "fy": e["fy"], "d": d, "e": end, "t": title, "v": vendor,
                    "a": amount, "o": 1 if sect == "教育委員会" else 0, "s": si, "p": p["page"], "f": flags, "floor": floor, "pp": printed,
                })
                n += 1
                total += 0 if "s" in flags else amount
        e.update(n=n, sum=total, pages=len(pages[e["file"]]))

    for r in recs:
        r.update(src="z", how="z", x={})
    for e in src_out:
        e.update(kind="z", name=f"随意契約締結状況（物品購入・委託等） 令和{e['fy'] - 2018}年度 {e['dept']}取扱い分 {e['month']}月")

    # ---- 1b. ほかの3つの資料（extract_extra.py の出力） ----
    extra_info = load_extra(recs, src_out)

    # ---- 2. 会社にまとめる ----
    for r in recs:
        r["base"], r["branch"] = company_of(r["v"])
    known = {r["base"] for r in recs}
    for r in recs:  # 「株式会社○○東京支店」（空白なし）: 「株式会社○○」という相手がほかにあるときだけ、支店名を切りはなす
        b = r["base"]
        if r["branch"] or not re.search(r"(支店|支社|営業所|本店|本社)$", b):
            continue
        for i in range(len(b) - 3, 3, -1):
            if b[:i] in known:
                r["base"], r["branch"] = b[:i], b[i:]
                break
    names = collections.Counter(r["base"] for r in recs)
    by_core = collections.defaultdict(set)
    for b in names:
        by_core[core_of(b)].add(b)
    merged = {}
    for b in names:  # 法人の種類が書かれていない名前は、同じ名前で種類つきの会社が1つだけあるとき、そこへ寄せる
        if b not in (KOJIN, BLANK) and core_of(b) == b:
            others = by_core[b] - {b}
            if len(others) == 1:
                merged[b] = next(iter(others))
    for r in recs:
        r["base"] = merged.get(r["base"], r["base"])

    # ---- 3. 分野 ----
    for r in recs:
        r["k"], r["kw"] = ("koji", "") if r.get("koji") else classify(r["t"])

    # ---- 3b. 場所・対象（分野とは別の、横断の札） ----
    pconf = json.loads((BASE / "data" / "places.json").read_text(encoding="utf-8"))
    for r in recs:
        text = nfkc(" ".join([r["t"], r["x"].get("place", ""), r["x"].get("outline", "")]))
        r["pl"] = []
        for pl in pconf["places"]:
            t = text
            for sk in pl.get("skip", []):
                t = t.replace(sk, "")
            if any((re.search(r"(?<![A-Za-z])" + re.escape(w) + r"(?![A-Za-z])", t) if re.fullmatch(r"[A-Za-z]+", w) else w in t) for w in pl["words"]):
                r["pl"].append(pl["id"])
    fac = facilities(recs)

    # ---- 4. 同じ件名の契約 ----
    groups = collections.defaultdict(list)
    for r in recs:
        groups[series_key(r["t"])].append(r)
    series, sid = [], {}
    for key, rs in groups.items():
        if len({r["fy"] for r in rs}) >= 2:
            sid[key] = len(series)
            series.append(key)
    for r in recs:
        r["sr"] = sid.get(series_key(r["t"]), -1)

    # ---- 書き出し ----
    recs.sort(key=lambda r: (r["d"], -(r["a"] or 0), r["id"]))
    comp_stat = collections.defaultdict(lambda: {"n": 0, "a": 0, "v": collections.Counter()})
    for r in recs:
        c = comp_stat[r["base"]]
        c["n"] += 1
        c["a"] += r["a"] or 0
        c["v"][r["v"]] += 1
    order = sorted(comp_stat, key=lambda b: (-comp_stat[b]["a"], b))
    cid = {b: i for i, b in enumerate(order)}
    companies = []
    for b in order:
        kind = "kojin" if b == KOJIN else "blank" if b == BLANK else ""
        name = "個人（区が名前を出していない相手）" if kind == "kojin" else "（原本の相手方の欄が空白）" if kind == "blank" else b
        companies.append({"name": name, "kind": kind, "as": [v for v, _ in comp_stat[b]["v"].most_common()]})

    OUT.mkdir(parents=True, exist_ok=True)
    cols = ["id", "fy", "d", "e", "t", "v", "c", "a", "k", "kw", "o", "s", "p", "f", "sr", "src", "how", "pl", "pp"]
    rows = [[r["id"], r["fy"], r["d"].isoformat(), r["e"].isoformat(), r["t"], r["v"], cid[r["base"]], r["a"], r["k"], r["kw"], r["o"], r["s"], r["p"], r["f"], r["sr"], r["src"], r["how"], ",".join(r["pl"]), r.get("pp")] for r in recs]
    # 公式の発表で確かめた、社名の変更・合併・事業の引きつぎ
    lconf = json.loads((BASE / "data" / "company-links.json").read_text(encoding="utf-8"))
    links, link_miss = [], []
    for ln in lconf["links"]:
        f, t = company_of(ln["from"])[0], company_of(ln["to"])[0]
        if f in cid and t in cid:
            links.append({"from": cid[f], "to": cid[t], "kind": ln["kind"], "date": ln["date"], "source": ln["source"], "by": ln["by"]})
        else:
            link_miss.append(ln["from"] + " → " + ln["to"])
    if link_miss:
        print("company-links.json にあるが、契約の相手に見つからない組: " + " / ".join(link_miss), file=sys.stderr)
    for r in recs:  # 見積に参加した会社が、契約の相手としても出てくるときは、その会社のページへつなげる
        for bid in r["x"].get("bids", []):
            base = merged.get(company_of(bid[0])[0], company_of(bid[0])[0])
            bid.append(cid.get(base, -1))
    extra = {r["id"]: r["x"] for r in recs if r["x"]}
    # 区が資料を差しかえて番号が変わった契約（前の番号 → いまの番号）。前に共有されたリンクからも開けるようにする
    ids = {r["id"] for r in recs}
    alias_path = BASE / "data" / "id-aliases.json"
    alias = {k: v for k, v in json.loads(alias_path.read_text(encoding="utf-8")).items() if k not in ids and v in ids} if alias_path.exists() else {}
    (OUT / "contracts.json").write_text(json.dumps({"cols": cols, "rows": rows, "companies": companies, "extra": extra, "links": links, "alias": alias}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    years = sorted({r["fy"] for r in recs})
    floors = {}
    for y in years:
        fl = collections.Counter(r["floor"] for r in recs if r["fy"] == y and r.get("floor"))
        floors[y] = sorted(fl)
    months = {y: sorted({(e["month"]) for e in src_out if e["kind"] == "z" and e["fy"] == y and not e.get("missing")}, key=lambda m: (m - 4) % 12) for y in years}
    cats = [{k: c[k] for k in ("id", "name", "en", "lead", "words")} | ({"skip": c["skip"]} if c.get("skip") else {}) | ({"bySource": True} if c.get("bySource") else {}) for c in conf["categories"]] + [conf["other"] | {"words": []}]
    kinds = []
    for k in KINDS:
        rs = [r for r in recs if r["src"] == k["id"]]
        kinds.append(k | {
            "n": len(rs), "sum": sum(r["a"] or 0 for r in rs if "s" not in r["f"]), "noAmount": sum(1 for r in rs if r["a"] is None),
            "from": min(r["d"] for r in rs).isoformat(), "to": max(r["d"] for r in rs).isoformat(),
            "byYear": {str(y): {"n": sum(1 for r in rs if r["fy"] == y), "to": max((r["d"] for r in rs if r["fy"] == y), default=None) and max(r["d"] for r in rs if r["fy"] == y).isoformat()} for y in years},
            "manual": sum(1 for r in rs if "m" in r["f"]),
        })
    meta = {
        "built": datetime.date.today().isoformat(),
        "page": PAGE_URL,
        "years": years,
        "partial": {str(y): months[y] for y in years if len(months[y]) < 12},
        "floors": {str(y): floors[y] for y in years},
        "titleLimit": TITLE_LIMIT,
        "categories": cats,
        "catNote": conf["note"],
        "sources": [{k: e[k] for k in e if k != "file"} | {"file": e["file"]} for e in src_out],
        "merged": [{"from": a, "to": b} for a, b in sorted(merged.items())],
        "series": len(series),
        "count": len(recs),
        "sum": sum(r["a"] or 0 for r in recs if "s" not in r["f"]),
        "sold": {"n": sum(1 for r in recs if "s" in r["f"]), "sum": sum(r["a"] or 0 for r in recs if "s" in r["f"])},  # 区が売った契約（合計に入れない）
        "kinds": kinds,
        "extraInfo": extra_info,
        "places": [{"id": p["id"], "name": p["name"], "words": p["words"]} for p in pconf["places"]],
        "placeNote": pconf["note"],
        "facilities": fac,
        "revisions": json.loads((BASE / "data" / "revisions.json").read_text(encoding="utf-8")) if (BASE / "data" / "revisions.json").exists() else [],
        "linkNote": lconf["note"],
    }
    (OUT / "meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=1), encoding="utf-8")

    if report:
        do_report(recs, src_out, checks, missing, merged, conf, series, companies)
        print("ほかの資料: " + json.dumps(extra_info, ensure_ascii=False))
        for k in kinds:
            print(f"  {k['name']}: {k['n']} 件（金額の記載なし {k['noAmount']}、目で写した {k['manual']}） {k['from']}〜{k['to']} " + " ".join(f"{y}:{v['n']}" for y, v in k["byYear"].items()))


KINDS = [
    {"id": "z", "name": "随意契約締結状況（物品購入・委託等）", "short": "随意契約（物品・委託）", "url": "https://www.city.setagaya.lg.jp/02234/8002.html",
     "what": "入札や見積合せによらずに、区が相手をえらんで結んだ、物品の購入や委託などの契約。月ごとの一覧。"},
    {"id": "k", "name": "随意契約締結状況（工事請負契約）", "short": "随意契約（工事）", "url": "https://www.city.setagaya.lg.jp/02234/8001.html",
     "what": "区が相手をえらんで結んだ工事の契約（130万円をこえるもの）。年度ごとの一覧で、随意契約にした理由が書かれている。"},
    {"id": "m", "name": "見積合せ結果", "short": "見積合せ", "url": "https://www.city.setagaya.lg.jp/02234/8000.html",
     "what": "何社かに見積を出してもらい、くらべて相手を決めた契約。1件ごとの「見積経過調書」に、各社の見積金額がのっている。"},
    {"id": "n", "name": "工事請負契約締結状況", "short": "工事（3,000万円〜1億8,000万円）", "url": "https://www.city.setagaya.lg.jp/02234/8006.html",
     "what": "予定価格が3,000万円以上1億8,000万円未満の工事の契約。入札で決めたものが中心で、予定価格と落札率がのっている。"},
]
KOJI_PREFIX = "土建設造"  # 見積合せの契約番号「世契○合第N号」の○。土木・建築・設備・造園は工事
tightk = lambda s: re.sub(r"\s", "", nfkc(s or ""))


def load_extra(recs, src_out):
    """随意契約（工事）・見積合せ・工事請負契約の3つの資料を、recs と src_out に足す。"""
    path = BASE / "data" / "raw" / "extra.json"
    data = json.loads(path.read_text(encoding="utf-8"))
    sources = [s for s in json.loads((BASE / "data" / "sources-extra.json").read_text(encoding="utf-8")) if s["file"].endswith(".pdf")]
    pages = {f["file"]: f["pages"] for f in data["files"]}
    sidx = {}
    for s in sources:
        kind = {8001: "k", 8000: "m", 8006: "n"}[s["pid"]]
        if kind == "k":
            name = f"随意契約締結状況（工事請負契約） 令和{s['year']}年度 {s['dept']}取扱い分"
        elif kind == "m":
            name = f"見積合せ結果 令和{s['cyear']}年{s['month']}月 {s['dept']}取扱い分"
        else:
            name = re.sub(r"（PDF.*", "", s["label"])
        sidx[s["file"]] = len(src_out)
        src_out.append({"kind": kind, "name": name, "url": s["url"], "file": s["file"], "pages": pages.get(s["file"], 0), "n": 0, "sum": 0,
                        "fy": 2018 + s["year"] if kind == "k" else None, "dept": s.get("dept") or "経理課", "month": s.get("month")})
    info = {"fucho": 0, "before": 0, "later": [], "dup": 0, "csv": data.get("csv", {})}
    last_fy = max(e["fy"] for e in src_out if e.get("fy"))  # 随意契約（物品・委託）が入っている最後の年度
    kouji, floors_k = {}, {}
    out = []
    for r in data["records"]:
        kind = r["kind"]
        d, e = datetime.date.fromisoformat(r["d"]), datetime.date.fromisoformat(r["e"])
        if kind == "m" and r.get("fucho"):
            info["fucho"] += fiscal(d) >= 2023  # 落札者が決まらなかった見積（契約になっていない）
            continue
        fy = 2018 + r["year"] if kind == "k" else fiscal(d)
        if fy < 2023:
            info["before"] += 1
            continue
        title, vendor = squash(r["t"]), squash(r["v"].replace("\u3000", " "))
        if fy > last_fy:
            # まだ始まっていない年度の契約（見積合せで、翌年度の4月1日から始まる単価契約など）。その年度の資料がそろってから入れる
            info["later"].append({"fy": fy, "d": r["d"], "t": title, "v": vendor, "kind": kind, "s": sidx[r["file"]], "p": r["page"]})
            continue
        t = nfkc(title + (r.get("atext") or ""))
        flags = ("u" if "単価契約" in t else "") + ("l" if "長期継続契約" in t else "") + ("g" if "概算契約" in t else "") + ("d" if "債務負担行為" in t else "")
        flags += "y" if (e - d).days > 366 else ""
        flags += "m" if r.get("manual") else ""
        flags += "c" if r.get("fromcsv") or r.get("fixed") else ""
        flags += "w" if kind == "k" and fiscal(d) != fy else ""
        flags += "s" if sold(nfkc(title)) else ""
        if kind == "k":
            m = re.search(r"[（(]\s*([0-9０-９]+)万円超", r.get("head") or "")
            if m:
                floors_k[fy] = int(nfkc(m.group(1))) * 10000
            x = {"no": r["no"], "type": r["type"], "place": r["place"], "outline": r["outline"], "reason": r["reason"]}
            how, koji = "z", True
        elif kind == "m":
            x = {"no": r["no"], "est": r["est"], "place": r.get("place", ""), "win": r.get("win"),
                 "bids": [[b["n"], [[c["r"], c["a"], c["s"]] for c in b["rounds"]]] for b in r["bids"]]}
            if tightk(r.get("outline")) != tightk(title):
                x["outline"] = r.get("outline", "")
            if r.get("note"):
                x["note"] = r["note"]
            if re.search(r"\d", r.get("planned") or ""):
                x["planned"] = int(re.sub(r"\D", "", r["planned"]))
            how, koji = "m", tightk(r["no"])[2:3] in KOJI_PREFIX
        else:
            x = {"planned": r["planned"], "rate": r["rate"], "outline": r["outline"], "method": r["method"]}
            how, koji = ("z" if "随意契約" in r["method"] else "b"), True
        rec = {
            "id": f"{Path(r['file']).stem}-{r['page']}-{r['row']}", "fy": fy, "d": d, "e": e, "t": title, "v": vendor, "a": r["a"],
            "o": 1 if r.get("dept") == "教育総務課" else 0, "s": sidx[r["file"]], "p": r["page"], "f": flags, "src": kind, "how": how, "x": x, "koji": koji,
        }
        if kind == "k":
            kouji[(tightk(title), r["a"])] = rec
        out.append(rec)
    # 「工事請負契約締結状況」のうち随意契約の行は、「随意契約締結状況（工事請負契約）」にも同じ契約がのっている。
    # 件名と契約金額が同じものは1件にまとめ、理由がのっているほうを残して、予定価格と落札率を足す
    keep = []
    for rec in out:
        twin = kouji.get((tightk(rec["t"]), rec["a"])) if rec["src"] == "n" and rec["how"] == "z" else None
        if twin:
            twin["x"].update(planned=rec["x"]["planned"], rate=rec["x"]["rate"], also=[rec["s"], rec["p"]])
            info["dup"] += 1
        else:
            keep.append(rec)
    for rec in keep:
        e = src_out[rec["s"]]
        e["n"] += 1
        e["sum"] += 0 if "s" in rec["f"] else rec["a"] or 0
    recs += keep
    info["floorsK"] = {str(y): v for y, v in sorted(floors_k.items())}
    info["tax"] = [sum(1 for r in keep if r["src"] == "m" and r["a"] and r["x"].get("win")), sum(1 for r in keep if r["src"] == "m" and r["a"] and r["x"].get("win") and abs(r["a"] - r["x"]["win"] * 1.1) < 1)]
    return info


def do_report(recs, src_out, checks, missing, merged, conf, series, companies):
    recs = [r for r in recs if r["src"] == "z"]  # この関数は、随意契約（物品・委託）の検算と集計
    # 検算: 表として取り出した行の数が、ページの文字を行ごとに読んだときの「日付2つではじまる行」の数と合うか
    # （表の罫線から読む方法と、文字のならびから読む方法の、2通りで数えて突き合わせる）
    bad = 0
    for fn, page, n, p in checks:
        if p.get("manual"):
            continue
        if p["nlines"] != n:
            bad += 1
            print(f"  行数が合わない: {fn} p{page} 表{n}行 文字{p['nlines']}行")
    print(f"検算: {len(checks)} ページ、{len(recs)} 行。" + ("すべて一致" if not bad else f"{bad} ページで不一致"))
    print(f"随意契約（物品・委託）のPDF {len({e['file'] for e in src_out if e['kind'] == 'z'})} 本（リンク {sum(1 for e in src_out if e['kind'] == 'z')} 件）")
    for e in missing:
        print(f"  取得できない月: {e['fy']}年度 {e['dept']} {e['month']}月（リンク先が別の月の {e['file']}）")
    by = collections.defaultdict(lambda: [0, 0])
    for r in recs:
        by[r["fy"]][0] += 1
        by[r["fy"]][1] += r["a"]
    for y, (n, a) in sorted(by.items()):
        print(f"  {y}年度: {n:5d} 件 {a:>16,} 円")
    print(f"会社 {len(companies)}（表記をまとめた {len(merged)} 件: {merged}）")
    print(f"同じ件名が2年度以上つづく契約: {len(series)} 種類、{sum(1 for r in recs if r['sr'] >= 0)} 件")
    flags = collections.Counter(f for r in recs for f in r["f"])
    print("印: " + " ".join(f"{k}={v}" for k, v in sorted(flags.items())))
    cat = collections.defaultdict(lambda: [0, 0])
    for r in recs:
        cat[r["k"]][0] += 1
        cat[r["k"]][1] += r["a"]
    names = {c["id"]: c["name"] for c in conf["categories"]} | {conf["other"]["id"]: conf["other"]["name"]}
    for k, (n, a) in sorted(cat.items(), key=lambda kv: -kv[1][1]):
        print(f"  {names[k]:12s} {n:5d} 件 {a / 1e8:8.1f} 億円")


if __name__ == "__main__":
    main()
