"""種子資料一致性檢查（T12）。

執行：
    cd backend
    .venv\\Scripts\\python -m tests.check_data

檢查項目：
1. 先修與路徑階段引用的 course_id 都存在
2. 硬性先修關係沒有循環
3. 路徑各階段的順序不違反硬性先修（先修課必須在更早的階段）
4. 同一階段的課程不衝堂
"""
from __future__ import annotations

import sys
from itertools import combinations
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from app.seed_data import COURSES, PATHS  # noqa: E402
from app.services import slots_overlap  # noqa: E402


def main() -> int:
    by_id = {c["id"]: c for c in COURSES}
    problems: list[str] = []

    # 1. 引用存在
    for c in COURSES:
        for p in c["prerequisites"]:
            if p["course_id"] not in by_id:
                problems.append(f"{c['id']} 的先修 {p['course_id']} 不存在")
    for path in PATHS:
        for st in path["stages"]:
            for cid in st["course_ids"]:
                if cid not in by_id:
                    problems.append(f"路徑 {path['id']} 階段「{st['label']}」引用不存在的課程 {cid}")
        for sk in path["skills"]:
            for cid in sk["course_ids"]:
                if cid not in by_id:
                    problems.append(f"路徑 {path['id']} 能力「{sk['name']}」引用不存在的課程 {cid}")

    # 2. 硬性先修無循環
    hard = {c["id"]: [p["course_id"] for p in c["prerequisites"] if p["type"] == "hard" and p["course_id"] in by_id]
            for c in COURSES}
    state: dict[str, int] = {}

    def visit(cid: str, trail: list[str]) -> None:
        if state.get(cid) == 1:
            problems.append("先修循環：" + " → ".join(trail + [cid]))
            return
        if state.get(cid) == 2:
            return
        state[cid] = 1
        for pre in hard[cid]:
            visit(pre, trail + [cid])
        state[cid] = 2

    for cid in hard:
        visit(cid, [])

    # 3. 階段順序不違反硬性先修；4. 同階段不衝堂
    for path in PATHS:
        seen_before: set[str] = set()
        for st in path["stages"]:
            ids = [cid for cid in st["course_ids"] if cid in by_id]
            in_path = {cid for s in path["stages"] for cid in s["course_ids"]}
            for cid in ids:
                for pre in hard[cid]:
                    if pre in in_path and pre not in seen_before:
                        problems.append(f"路徑 {path['id']}「{st['label']}」的 {by_id[cid]['name']} 需先修 {by_id[pre]['name']}，但先修課未排在更早階段")
            for a, b in combinations(ids, 2):
                hits = slots_overlap(by_id[a]["slots"], by_id[b]["slots"])
                if hits:
                    problems.append(f"路徑 {path['id']}「{st['label']}」{by_id[a]['name']} 與 {by_id[b]['name']} 衝堂：{'、'.join(hits)}")
            seen_before |= set(ids)

    print(f"課程 {len(COURSES)} 門、路徑 {len(PATHS)} 條")
    if problems:
        print(f"FAIL 發現 {len(problems)} 個問題：")
        for p in problems:
            print("  -", p)
        return 1
    print("PASS 先修引用存在、無循環、階段順序符合先修、同階段不衝堂")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
