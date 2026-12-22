"""同課號不同老師比對、課程討論串、按讚、多職涯共同點的測試。

執行：
    cd backend
    .venv\\Scripts\\python -m tests.test_ms4
"""
from __future__ import annotations

import asyncio
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
TEST_DB = ROOT / "tests" / "test_ms4.db"
if TEST_DB.exists():
    TEST_DB.unlink()
os.environ["DATABASE_URL"] = f"sqlite:///{TEST_DB.as_posix()}"

from app.main import on_startup  # noqa: E402
from tests.test_api import call  # noqa: E402

FAILED = []


def check(cond, msg):
    print(("PASS " if cond else "FAIL ") + msg)
    if not cond:
        FAILED.append(msg)


async def main():
    on_startup()

    # ---- 同課號不同老師
    s, r = await call("GET", "/api/courses/elec1/sections")
    secs = r["sections"]
    check(s == 200 and len(secs) == 3 and len({x["instructor"] for x in secs}) == 3,
          f"電子學一有 {len(secs)} 個流水號、不同老師：{[x['serial'] for x in secs]}")
    check(all(sum(g["weight"] for g in x["grading"]) == 100 for x in secs), "每班評分比例加總 100%")
    check(any(h["label"] == "負擔最輕" and h["serial"] == "32103" for h in r["highlights"]), "比較重點：負擔最輕為 32103")
    rated = {x["serial"]: x["review_count"] for x in secs}
    check(rated["32102"] >= 1, f"各班評價數 {rated}")

    s, r = await call("GET", "/api/courses/em1/sections")
    check(s == 200 and len(r["sections"]) == 1 and r["sections"][0]["serial"] is None, "未整理班次的課回傳單一班")

    s, r = await call("GET", "/api/sections/41003")
    check(s == 200 and r["course"]["id"] == "prog" and len(r["siblings"]) == 2, "查詢流水號 41003 → 計算機程式設計，另有 2 班")
    s, _ = await call("GET", "/api/sections/99999")
    check(s == 404, "不存在的流水號 → 404")

    s, r = await call("POST", "/api/courses/elec1/reviews",
                      {"rating": 4, "workload": 3, "comment": "x", "section_serial": "41003"})
    check(s == 400, "評價填了別門課的流水號 → 400")
    s, r = await call("POST", "/api/courses/elec1/reviews",
                      {"rating": 4, "workload": 3, "comment": "x", "section_serial": "32101"})
    check(s == 201 and r["section_serial"] == "32101", "評價可標註修的是哪一班")

    s, cs = await call("GET", "/api/courses?q=EE2001")
    check(s == 200 and cs[0]["section_count"] == 3, "課程列表顯示開課班數")

    # ---- 討論串
    s, ts = await call("GET", "/api/courses/elec1/threads")
    check(s == 200 and len(ts) == 1 and ts[0]["reply_count"] == 1, "種子討論串含 1 則回覆")
    s, t = await call("POST", "/api/courses/elec1/threads",
                      {"author": "B14", "tag": "問題", "title": "乙老師的模擬專題要用什麼軟體？", "body": "",
                       "section_serial": "32102"})
    check(s == 201 and t["section_serial"] == "32102", "針對特定班發起討論")
    s, _ = await call("POST", "/api/courses/elec1/threads", {"tag": "閒聊", "title": "x"})
    check(s == 400, "不支援的分類 → 400")
    s, _ = await call("POST", "/api/courses/elec1/threads", {"tag": "問題", "title": ""})
    check(s == 422, "空標題 → 422")
    s, t2 = await call("POST", f"/api/threads/{t['id']}/replies", {"author": "B11", "body": "HSPICE"})
    check(s == 201 and t2["reply_count"] == 1, "回覆討論串")
    s, ts = await call("GET", "/api/courses/elec1/threads")
    check(ts[0]["id"] == t["id"], "最新活動的討論串排最前")
    s, ts = await call("GET", "/api/courses/elec1/threads?section=32102")
    check(len(ts) == 1, "依班次篩選討論串")
    s, _ = await call("POST", f"/api/threads/{t2['replies'][0]['id']}/replies", {"body": "x"})
    check(s == 404, "不能回覆一則回覆")

    # ---- 按讚
    s, _ = await call("POST", "/api/likes", {"target_type": "post", "target_id": str(t["id"])})
    check(s == 400, "沒有身分不能按讚")
    s, r = await call("POST", "/api/likes", {"target_type": "post", "target_id": str(t["id"])}, client_id="browser-aaaa")
    check(s == 200 and r["liked"] and r["likes"] == 1, "匿名瀏覽器按讚討論串")
    s, r = await call("POST", "/api/likes", {"target_type": "post", "target_id": str(t["id"])}, client_id="browser-bbbb")
    check(r["likes"] == 2, "另一個瀏覽器按讚 → 2")
    s, th = await call("GET", f"/api/threads/{t['id']}", client_id="browser-aaaa")
    check(th["liked"] and th["likes"] == 2, "讀取時帶出「我按過讚」")
    s, r = await call("POST", "/api/likes", {"target_type": "post", "target_id": str(t["id"])}, client_id="browser-aaaa")
    check(not r["liked"] and r["likes"] == 1, "再按一次收回")

    s, u = await call("POST", "/api/register", {"username": "liker", "password": "pass1234"})
    s, c = await call("GET", "/api/courses/elec1")
    rid = str(c["reviews"][0]["id"])
    s, r = await call("POST", "/api/likes", {"target_type": "review", "target_id": rid}, token=u["token"])
    check(r["liked"] and r["likes"] == 1, "登入帳號替評價按讚")
    s, c = await call("GET", "/api/courses/elec1", token=u["token"])
    check(c["reviews"][0]["liked"] and c["reviews"][0]["likes"] == 1 and c["thread_count"] == 2,
          "課程頁帶出評價讚數與討論串數")
    s, _ = await call("POST", "/api/likes", {"target_type": "review", "target_id": "999999"}, client_id="browser-aaaa")
    check(s == 404, "對不存在的評價按讚 → 404")
    s, _ = await call("POST", "/api/likes", {"target_type": "path", "target_id": "1"}, client_id="browser-aaaa")
    check(s == 400, "不支援的按讚類型 → 400")
    s, subs = await call("GET", "/api/submissions")
    before = subs[0]["likes"]
    s, r = await call("POST", "/api/likes", {"target_type": "submission", "target_id": str(subs[0]["id"])}, client_id="browser-aaaa")
    check(r["likes"] == before + 1, f"投稿按讚 {before} → {r['likes']}")

    # ---- 多職涯共同點
    s, r = await call("GET", "/api/paths/common")
    check(s == 200 and len(r["paths"]) == 20, f"全部 20 條路徑的共同點：每條都要 {[c['name'] for c in r['core']]}")
    check(all(c["path_count"] >= 2 for c in r["shared"]) and len(r["overlap"]) == 190, f"共用課程 {len(r['shared'])} 門、兩兩比較 {len(r['overlap'])} 組")
    s, r = await call("GET", "/api/paths/common?ids=analog-ic,digital-ic,rf-ic")
    names = [c["name"] for c in r["core"]]
    check(s == 200 and "電路學" in names, f"三條 IC 路徑共同基礎：{names}（{r['core_credits']} 學分）")
    check(r["shared_skills"], f"共用能力 {len(r['shared_skills'])} 組，例：{r['shared_skills'][0]['a']['skill']} ↔ {r['shared_skills'][0]['b']['skill']}")
    s, _ = await call("GET", "/api/paths/common?ids=analog-ic")
    check(s == 400, "只選一條 → 400")
    s, _ = await call("GET", "/api/paths/common?ids=analog-ic,nope")
    check(s == 404, "不存在的路徑 → 404")
    s, p = await call("GET", "/api/paths/analog-ic")
    check(s == 200 and p["id"] == "analog-ic", "原本的路徑詳情不受影響")

    print("ALL PASS" if not FAILED else f"{len(FAILED)} FAILED")
    return not FAILED


if __name__ == "__main__":
    ok = asyncio.run(main())
    if TEST_DB.exists():
        TEST_DB.unlink()
    sys.exit(0 if ok else 1)
