"""Build 第G組_MS2.docx from 第G組_MS2.md with a compact, full-width layout."""
import re, sys, os
from docx import Document
from docx.shared import Pt, Cm, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.oxml.ns import qn
from docx.oxml import OxmlElement

MD = sys.argv[1]
OUT = sys.argv[2]
BASE = os.path.dirname(MD)

LATIN = "Arial"
CJK = "Microsoft JhengHei"
MONO = "Consolas"
PAGE_W = Cm(21.0)
MARGIN = Cm(1.6)
TEXT_W = PAGE_W - 2 * MARGIN
ACCENT = RGBColor(0x1F, 0x3A, 0x5F)


def set_fonts(run, latin=LATIN, cjk=CJK, size=None, bold=None, color=None):
    run.font.name = latin
    rpr = run._element.get_or_add_rPr()
    rf = rpr.find(qn("w:rFonts"))
    if rf is None:
        rf = OxmlElement("w:rFonts")
        rpr.insert(0, rf)
    rf.set(qn("w:ascii"), latin)
    rf.set(qn("w:hAnsi"), latin)
    rf.set(qn("w:eastAsia"), cjk)
    rf.set(qn("w:cs"), latin)
    if size is not None:
        run.font.size = Pt(size)
    if bold is not None:
        run.font.bold = bold
    if color is not None:
        run.font.color.rgb = color


def para_fmt(p, before=0, after=4, line=1.08, keep_next=False):
    pf = p.paragraph_format
    pf.space_before = Pt(before)
    pf.space_after = Pt(after)
    pf.line_spacing = line
    if keep_next:
        pf.keep_with_next = True


def shade(el, fill):
    """el: a w:tcPr or w:pPr element."""
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:color"), "auto")
    shd.set(qn("w:fill"), fill)
    el.append(shd)


INLINE = re.compile(r"(\*\*.+?\*\*|`[^`]+`|https?://\S+)")


def add_inline(p, text, size=10.5, bold=False, color=None):
    for part in INLINE.split(text):
        if not part:
            continue
        if part.startswith("**") and part.endswith("**"):
            r = p.add_run(part[2:-2])
            set_fonts(r, size=size, bold=True, color=color)
        elif part.startswith("`") and part.endswith("`"):
            r = p.add_run(part[1:-1])
            set_fonts(r, latin=MONO, cjk=CJK, size=size - 0.5, bold=bold, color=color)
        elif part.startswith("http"):
            r = p.add_run(part)
            set_fonts(r, size=size, bold=bold, color=RGBColor(0x1A, 0x56, 0xA8))
            r.font.underline = True
        else:
            r = p.add_run(part)
            set_fonts(r, size=size, bold=bold, color=color)


def heading(doc, text, level):
    p = doc.add_paragraph()
    sizes = {1: 17, 2: 13.5, 3: 11.5}
    before = {1: 0, 2: 10, 3: 7}
    after = {1: 4, 2: 4, 3: 3}
    add_inline(p, text, size=sizes[level], bold=True, color=ACCENT if level <= 2 else None)
    para_fmt(p, before=before[level], after=after[level], keep_next=True)
    if level == 2:
        pPr = p._p.get_or_add_pPr()
        bdr = OxmlElement("w:pBdr")
        bottom = OxmlElement("w:bottom")
        bottom.set(qn("w:val"), "single")
        bottom.set(qn("w:sz"), "6")
        bottom.set(qn("w:space"), "1")
        bottom.set(qn("w:color"), "1F3A5F")
        bdr.append(bottom)
        pPr.append(bdr)
    return p


def body(doc, text, after=4):
    p = doc.add_paragraph()
    add_inline(p, text)
    para_fmt(p, after=after)
    return p


def numbered(doc, items):
    for i, t in enumerate(items, 1):
        p = doc.add_paragraph()
        add_inline(p, f"{i}. {t}")
        pf = p.paragraph_format
        pf.left_indent = Cm(0.6)
        pf.first_line_indent = Cm(-0.6)
        para_fmt(p, after=1 if i < len(items) else 4)


def code_block(doc, lines):
    for i, line in enumerate(lines):
        p = doc.add_paragraph()
        r = p.add_run(line if line else " ")
        set_fonts(r, latin=MONO, cjk=CJK, size=8.5)
        pf = p.paragraph_format
        pf.space_before = Pt(0)
        pf.space_after = Pt(5 if i == len(lines) - 1 else 0)
        pf.line_spacing = 1.0
        pf.keep_with_next = i < len(lines) - 1
        pf.left_indent = Cm(0.3)
        shade(p._p.get_or_add_pPr(), "F3F4F6")


def set_cell_margins(table, top=40, bottom=40, left=70, right=70):
    tblPr = table._tbl.tblPr
    mar = OxmlElement("w:tblCellMar")
    for k, v in (("top", top), ("left", left), ("bottom", bottom), ("right", right)):
        e = OxmlElement(f"w:{k}")
        e.set(qn("w:w"), str(v))
        e.set(qn("w:type"), "dxa")
        mar.append(e)
    tblPr.append(mar)


def set_col_widths(table, widths):
    table.autofit = False
    tblPr = table._tbl.tblPr
    tblW = tblPr.find(qn("w:tblW"))
    if tblW is None:
        tblW = OxmlElement("w:tblW")
        tblPr.append(tblW)
    tblW.set(qn("w:w"), str(int(sum(widths) / 635)))
    tblW.set(qn("w:type"), "dxa")
    layout = OxmlElement("w:tblLayout")
    layout.set(qn("w:type"), "fixed")
    tblPr.append(layout)
    grid = table._tbl.tblGrid
    for gc, w in zip(grid.findall(qn("w:gridCol")), widths):
        gc.set(qn("w:w"), str(int(w / 635)))
    for row in table.rows:
        for cell, w in zip(row.cells, widths):
            cell.width = w


def text_len(s):
    # CJK chars are roughly twice as wide as Latin ones
    return sum(1.0 if ord(c) > 0x2E7F else 0.55 for c in s)


def col_widths(rows):
    ncol = len(rows[0])
    weights = []
    for c in range(ncol):
        body_lens = [text_len(r[c]) for r in rows[1:]] or [0]
        head = text_len(rows[0][c])
        avg = sum(body_lens) / len(body_lens)
        longest = max(body_lens)
        if longest <= 11:
            w = max(head, longest) + 0.5
        else:
            w = max(head, 0.6 * avg + 0.4 * longest)
        weights.append(min(max(w, 4.0), 34.0) + 1.5)
    total = sum(weights)
    return [int(TEXT_W * w / total) for w in weights]


def data_table(doc, rows):
    t = doc.add_table(rows=len(rows), cols=len(rows[0]))
    t.style = "Table Grid"
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    set_cell_margins(t)
    widths = col_widths(rows)
    set_col_widths(t, widths)
    for ri, row in enumerate(rows):
        for ci, text in enumerate(row):
            cell = t.cell(ri, ci)
            p = cell.paragraphs[0]
            add_inline(p, text, size=9, bold=(ri == 0))
            para_fmt(p, after=0, line=1.05)
            if ri == 0:
                shade(cell._tc.get_or_add_tcPr(), "E8EDF3")
    # keep header row with the next row and repeat on page break
    keep_rows = len(rows) if len(rows) <= 7 else 1
    for row in t.rows[:keep_rows]:
        for cell in row.cells:
            for p in cell.paragraphs:
                p.paragraph_format.keep_with_next = True
    trPr = t.rows[0]._tr.get_or_add_trPr()
    th = OxmlElement("w:tblHeader")
    th.set(qn("w:val"), "true")
    trPr.append(th)
    cant = OxmlElement("w:cantSplit")
    cant.set(qn("w:val"), "true")
    for row in t.rows:
        row._tr.get_or_add_trPr().append(cant.__copy__())
    spacer = doc.add_paragraph()
    para_fmt(spacer, after=0, line=0.6)
    for r in spacer.runs:
        r.font.size = Pt(4)
    spacer.paragraph_format.space_after = Pt(2)
    spacer_rpr = spacer._p.get_or_add_pPr()
    return t


IMG = re.compile(r"!\[\]\(([^)]+)\)")


def image_table(doc, rows):
    """rows alternate: image row, caption row; each pair becomes one table row."""
    pairs = [(rows[k], rows[k + 1]) for k in range(0, len(rows), 2)]
    t = doc.add_table(rows=len(pairs), cols=2)
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    set_cell_margins(t, top=20, bottom=20, left=40, right=40)
    w = int(TEXT_W / 2)
    set_col_widths(t, [w, w])
    img_w = Cm(6.6)
    for ri, (imgs, caps) in enumerate(pairs):
        for ci in range(2):
            cell = t.cell(ri, ci)
            p = cell.paragraphs[0]
            p.alignment = WD_ALIGN_PARAGRAPH.CENTER
            m = IMG.search(imgs[ci])
            p.add_run().add_picture(os.path.join(BASE, m.group(1)), width=img_w)
            para_fmt(p, after=1, line=1.0)
            c = cell.add_paragraph()
            c.alignment = WD_ALIGN_PARAGRAPH.CENTER
            add_inline(c, caps[ci], size=9)
            para_fmt(c, after=3, line=1.05)
        row = t.rows[ri]
        cant = OxmlElement("w:cantSplit")
        cant.set(qn("w:val"), "true")
        row._tr.get_or_add_trPr().append(cant)
    spacer = doc.add_paragraph()
    para_fmt(spacer, after=0, line=0.6)
    return t


def add_page_number(section):
    p = section.footer.paragraphs[0]
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    r = p.add_run()
    set_fonts(r, size=9)
    for tag, text in (("begin", None), (None, "PAGE"), ("end", None)):
        if tag:
            fc = OxmlElement("w:fldChar")
            fc.set(qn("w:fldCharType"), tag)
            r._r.append(fc)
        else:
            it = OxmlElement("w:instrText")
            it.set(qn("xml:space"), "preserve")
            it.text = text
            r._r.append(it)


def parse_table_rows(lines):
    rows = []
    for ln in lines:
        if re.match(r"^\|\s*(---|:-+:?)\s*\|", ln):
            continue
        cells = [c.strip() for c in ln.strip().strip("|").split("|")]
        rows.append(cells)
    return rows


def build():
    doc = Document()
    sec = doc.sections[0]
    sec.page_width = PAGE_W
    sec.page_height = Cm(29.7)
    sec.left_margin = sec.right_margin = MARGIN
    sec.top_margin = Cm(1.5)
    sec.bottom_margin = Cm(1.5)
    sec.footer_distance = Cm(0.7)
    add_page_number(sec)

    normal = doc.styles["Normal"]
    normal.font.name = LATIN
    normal.font.size = Pt(10.5)
    normal.element.rPr.rFonts.set(qn("w:eastAsia"), CJK)

    lines = open(MD, encoding="utf-8").read().splitlines()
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
            code_block(doc, buf)
            i = j + 1
            continue
        if ln.startswith("|"):
            j = i
            buf = []
            while j < len(lines) and lines[j].startswith("|"):
                buf.append(lines[j])
                j += 1
            rows = parse_table_rows(buf)
            if any(IMG.search(c) for r in rows for c in r):
                rows = [r for r in rows if any(c for c in r)]
                image_table(doc, rows)
            else:
                data_table(doc, rows)
            i = j
            continue
        if re.match(r"^\d+\. ", ln):
            j = i
            items = []
            while j < len(lines) and re.match(r"^\d+\. ", lines[j]):
                items.append(re.sub(r"^\d+\. ", "", lines[j]))
                j += 1
            numbered(doc, items)
            i = j
            continue
        m = re.match(r"^(#{1,3}) (.*)", ln)
        if m:
            level = len(m.group(1))
            heading(doc, m.group(2), level)
            i += 1
            continue
        if ln.startswith("**專題名稱"):
            # title block: two bold lines under the H1
            p = doc.add_paragraph()
            add_inline(p, ln, size=10.5)
            para_fmt(p, after=1)
            i += 1
            nxt = lines[i]
            p = doc.add_paragraph()
            add_inline(p, nxt.replace("　　", "    "), size=10)
            para_fmt(p, after=6)
            i += 1
            continue
        body(doc, ln)
        i += 1
    doc.save(OUT)


build()
print("saved", OUT)
