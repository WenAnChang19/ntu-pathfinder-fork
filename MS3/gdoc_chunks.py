"""Split a markdown report into chunks and emit Google Docs batchUpdate requests.

usage:
  python gdoc_chunks.py count MD.md
  python gdoc_chunks.py emit MD.md CHUNK_INDEX END_INDEX REVISION TAB_ID  > requests.json

Each chunk is either a run of text blocks (headings, paragraphs, code lines)
or exactly one table. Requests append at END_INDEX - 1 (body end index from
`docs_index.py outline`). Positions are UTF-16 code units.
"""
import json, re, sys

IMG = re.compile(r"!\[\]\(([^)]+)\)\{[^}]*\}")
INLINE = re.compile(r"(\*\*.+?\*\*|`[^`]+`)")


def u16(s):
    return len(s.encode("utf-16-le")) // 2


def parse(md):
    lines = md.splitlines()
    blocks = []  # (kind, payload)
    i = 0
    while i < len(lines):
        ln = lines[i]
        if not ln.strip():
            i += 1
            continue
        if ln.startswith("```"):
            j = i + 1
            buf = []
            while j < len(lines) and not lines[j].startswith("```"):
                buf.append(lines[j])
                j += 1
            blocks.append(("code", buf))
            i = j + 1
            continue
        if ln.startswith("|"):
            j = i
            rows = []
            while j < len(lines) and lines[j].startswith("|"):
                if not re.match(r"^\|\s*---", lines[j]):
                    rows.append([c.strip() for c in lines[j].strip().strip("|").split("|")])
                j += 1
            if any(IMG.search(c) for r in rows for c in r):
                # keep only caption rows; drop the empty header row
                rows = [r for r in rows if any(r) and not any(IMG.search(c) for c in r)]
                blocks.append(("captions", rows))
            else:
                blocks.append(("table", rows))
            i = j
            continue
        m = re.match(r"^(#{1,3}) (.*)", ln)
        if m:
            blocks.append((f"h{len(m.group(1))}", m.group(2)))
        else:
            blocks.append(("p", ln))
        i += 1
    # group into chunks
    chunks = []
    cur = []
    for b in blocks:
        if b[0] in ("table", "captions"):
            if cur:
                chunks.append(("text", cur))
                cur = []
            chunks.append(b)
        else:
            cur.append(b)
    if cur:
        chunks.append(("text", cur))
    return chunks


def strip_inline(text):
    """Return (plain, bold_ranges, code_ranges) with ranges relative to plain, in UTF-16 units."""
    plain = ""
    bold, code = [], []
    pos = 0
    for part in INLINE.split(text):
        if not part:
            continue
        if part.startswith("**") and part.endswith("**"):
            t = part[2:-2]
            bold.append((pos, pos + u16(t)))
        elif part.startswith("`") and part.endswith("`"):
            t = part[1:-1]
            code.append((pos, pos + u16(t)))
        else:
            t = part
        plain += t
        pos += u16(t)
    return plain, bold, code


def text_requests(blocks, at, first_in_doc):
    """Insert paragraphs at `at` (= end index - 1). Returns (requests, inserted_length)."""
    paras = []  # (plain, style, bold, code, is_code_line, last_code)
    for kind, payload in blocks:
        if kind == "code":
            for k, line in enumerate(payload):
                paras.append((line if line else " ", "NORMAL_TEXT", [], [], True, k == len(payload) - 1))
        else:
            plain, bold, code = strip_inline(payload)
            style = {"h1": "HEADING_1", "h2": "HEADING_2", "h3": "HEADING_3"}.get(kind, "NORMAL_TEXT")
            paras.append((plain, style, bold, code, False, False))
    # text: each paragraph followed by \n; the first one is preceded by \n unless doc is empty
    prefix = "" if first_in_doc else "\n"
    text = prefix + "\n".join(p[0] for p in paras)
    reqs = [{"insertText": {"location": {"index": at}, "text": text}}]
    # paragraph positions
    pos = at + u16(prefix)
    styles = []
    for plain, style, bold, code, is_code, last_code in paras:
        start, end = pos, pos + u16(plain)
        styles.append((start, end, style, bold, code, is_code, last_code))
        pos = end + 1
    # apply from highest to lowest so nothing shifts (styles don't shift anyway, but keep tidy)
    for start, end, style, bold, code, is_code, last_code in reversed(styles):
        rng = {"startIndex": start, "endIndex": end + 1}
        pstyle = {"namedStyleType": style}
        fields = "namedStyleType"
        if is_code:
            pstyle.update({"shading": {"backgroundColor": {"color": {"rgbColor": {"red": 0.953, "green": 0.957, "blue": 0.965}}}},
                           "indentStart": {"magnitude": 10, "unit": "PT"},
                           "spaceAbove": {"magnitude": 0, "unit": "PT"},
                           "spaceBelow": {"magnitude": 6 if last_code else 0, "unit": "PT"},
                           "lineSpacing": 100})
            fields = "namedStyleType,shading,indentStart,spaceAbove,spaceBelow,lineSpacing"
        elif style == "NORMAL_TEXT":
            pstyle.update({"spaceBelow": {"magnitude": 6, "unit": "PT"}, "lineSpacing": 108})
            fields = "namedStyleType,spaceBelow,lineSpacing"
        reqs.append({"updateParagraphStyle": {"range": rng, "paragraphStyle": pstyle, "fields": fields}})
        if style.startswith("HEADING"):
            size = {"HEADING_1": 17, "HEADING_2": 14, "HEADING_3": 11.5}[style]
            ts = {"bold": True, "fontSize": {"magnitude": size, "unit": "PT"},
                  "weightedFontFamily": {"fontFamily": "Arial", "weight": 700}}
            if style != "HEADING_3":
                ts["foregroundColor"] = {"color": {"rgbColor": {"red": 0.122, "green": 0.227, "blue": 0.373}}}
            reqs.append({"updateTextStyle": {"range": {"startIndex": start, "endIndex": end},
                                             "textStyle": ts, "fields": "bold,fontSize,weightedFontFamily" + (",foregroundColor" if style != "HEADING_3" else "")}})
        elif end > start:
            base = {"bold": False, "fontSize": {"magnitude": 9.5 if is_code else 10.5, "unit": "PT"},
                    "weightedFontFamily": {"fontFamily": "Consolas" if is_code else "Arial", "weight": 400}}
            reqs.append({"updateTextStyle": {"range": {"startIndex": start, "endIndex": end},
                                             "textStyle": base, "fields": "bold,fontSize,weightedFontFamily"}})
            for b0, b1 in bold:
                reqs.append({"updateTextStyle": {"range": {"startIndex": start + b0, "endIndex": start + b1},
                                                 "textStyle": {"bold": True}, "fields": "bold"}})
            for c0, c1 in code:
                reqs.append({"updateTextStyle": {"range": {"startIndex": start + c0, "endIndex": start + c1},
                                                 "textStyle": {"weightedFontFamily": {"fontFamily": "Consolas", "weight": 400},
                                                               "fontSize": {"magnitude": 10, "unit": "PT"}},
                                                 "fields": "weightedFontFamily,fontSize"}})
    return reqs, u16(text)


def table_requests(rows, at, bold_header, font_size=9):
    """insertTable at `at` and fill cells; from the skill's index formula. Styles are applied
    over whole ranges after filling, so each cell costs one request."""
    R, C = len(rows), len(rows[0])
    reqs = [{"insertTable": {"rows": R, "columns": C, "location": {"index": at}}}]
    after = at + 3 + R * (2 * C + 1)
    reqs.append({"updateParagraphStyle": {"range": {"startIndex": after, "endIndex": after + 1},
                                          "paragraphStyle": {"namedStyleType": "NORMAL_TEXT"}, "fields": "namedStyleType"}})
    cells = []
    for r in range(R):
        for c in range(C):
            cells.append((r, c, at + 4 + r * (2 * C + 1) + 2 * c))
    inline = []  # (abs_start, abs_end, kind) computed after all inserts (final positions)
    total = 0
    row0 = 0
    final_pos = {}
    shift = 0
    for r, c, idx in cells:
        plain, bold, code = strip_inline(rows[r][c]) if c < len(rows[r]) else ("", [], [])
        final_pos[(r, c)] = idx + shift
        for b0, b1 in bold:
            inline.append((idx + shift + b0, idx + shift + b1, "bold"))
        for c0, c1 in code:
            inline.append((idx + shift + c0, idx + shift + c1, "code"))
        n = u16(plain)
        shift += n
        total += n
        if r == 0:
            row0 += n
    for r, c, idx in reversed(cells):
        plain = strip_inline(rows[r][c])[0] if c < len(rows[r]) else ""
        if plain:
            reqs.append({"insertText": {"location": {"index": idx}, "text": plain}})
    t_start, t_end = at + 1, after + total
    reqs.append({"updateTextStyle": {"range": {"startIndex": t_start, "endIndex": t_end},
                                     "textStyle": {"bold": False, "fontSize": {"magnitude": font_size, "unit": "PT"},
                                                   "weightedFontFamily": {"fontFamily": "Arial", "weight": 400}},
                                     "fields": "bold,fontSize,weightedFontFamily"}})
    reqs.append({"updateParagraphStyle": {"range": {"startIndex": t_start, "endIndex": t_end},
                                          "paragraphStyle": {"namedStyleType": "NORMAL_TEXT",
                                                             "spaceAbove": {"magnitude": 1, "unit": "PT"},
                                                             "spaceBelow": {"magnitude": 1, "unit": "PT"}, "lineSpacing": 100},
                                          "fields": "namedStyleType,spaceAbove,spaceBelow,lineSpacing"}})
    for a, b, kind in inline:
        if kind == "bold":
            reqs.append({"updateTextStyle": {"range": {"startIndex": a, "endIndex": b}, "textStyle": {"bold": True}, "fields": "bold"}})
        else:
            reqs.append({"updateTextStyle": {"range": {"startIndex": a, "endIndex": b},
                                             "textStyle": {"weightedFontFamily": {"fontFamily": "Consolas", "weight": 400}},
                                             "fields": "weightedFontFamily"}})
    if bold_header:
        reqs.append({"updateTextStyle": {"range": {"startIndex": at + 2, "endIndex": at + 3 + 2 * C + row0},
                                         "textStyle": {"bold": True}, "fields": "bold"}})
        reqs.append({"updateTableCellStyle": {
            "tableRange": {"tableCellLocation": {"tableStartLocation": {"index": at + 1}, "rowIndex": 0, "columnIndex": 0},
                           "rowSpan": 1, "columnSpan": C},
            "tableCellStyle": {"backgroundColor": {"color": {"rgbColor": {"red": 0.91, "green": 0.929, "blue": 0.953}}}},
            "fields": "backgroundColor"}})
    return reqs


def main():
    cmd, md = sys.argv[1], sys.argv[2]
    chunks = parse(open(md, encoding="utf-8").read())
    if cmd == "count":
        for k, ch in enumerate(chunks):
            kind = ch[0]
            desc = f"{len(ch[1])} blocks" if kind == "text" else f"{len(ch[1])}x{len(ch[1][0])}"
            print(k, kind, desc)
        return
    start, stop, end, rev, tab = int(sys.argv[3]), int(sys.argv[4]), int(sys.argv[5]), sys.argv[6], sys.argv[7]
    at = end - 1
    reqs = []
    for idx in range(start, stop):
        kind, payload = chunks[idx]
        if kind == "text":
            r, n = text_requests(payload, at, first_in_doc=(idx == 0))
            reqs += r
            at += n
        else:
            rows = payload
            R, C = len(rows), len(rows[0])
            reqs += table_requests(rows, at, bold_header=(kind == "table"), font_size=9)
            cells = sum(u16(strip_inline(c)[0]) for row in rows for c in row)
            at = at + 3 + R * (2 * C + 1) + cells
    sys.stderr.write(f"predicted end index after batch: {at + 1}\n")
    out = {"requests": reqs, "writeControl": {"requiredRevisionId": rev}}
    json.dump(out, sys.stdout, ensure_ascii=False)


main()
