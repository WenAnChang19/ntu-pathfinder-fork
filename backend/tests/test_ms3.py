"""Milestone 3 補充測試：例外輸入、資料庫 CRUD、權限與整合流程。

執行：
    cd backend
    .venv\\Scripts\\python -m tests.test_ms3
"""
from __future__ import annotations

import asyncio
import os
import sqlite3
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
TEST_DB = ROOT / "tests" / "test_ms3.db"
if TEST_DB.exists():
    TEST_DB.unlink()
os.environ["DATABASE_URL"] = f"sqlite:///{TEST_DB.as_posix()}"

from app.main import app, on_startup  # noqa: E402
from tests.test_api import call  # noqa: E402

RESULTS: list[tuple[str, str, bool, str]] = []


def record(tid: str, title: str, cond: bool, actual: str):
    RESULTS.append((tid, title, cond, actual))
    print(("PASS " if cond else "FAIL ") + f"{tid} {title} -> {actual}")


async def main():
    on_startup()

    # T9 學分上限：單學期超過 25 學分
    s, r = await call("POST", "/api/plans/check", {
        "completed_course_ids": [],
        "semesters": [{"label": "大二上", "term": "上",
                        "course_ids": ["calc1", "phys1", "prog", "circuit", "linalg", "dsa", "elec1", "em1", "signal"]}],
    })
    sem = r["semesters"][0]
    credit_errs = [i for i in sem["issues"] if i["kind"] == "credits" and i["level"] == "error"]
    record("T9", "學分上限", s == 200 and sem["credits"] > 25 and credit_errs,
           f"{sem['credits']} 學分，{credit_errs[0]['message'] if credit_errs else '無 credits error'}")

    # T10 管理員密碼錯誤
    s, r = await call("POST", "/api/submissions", {"author": "ms3", "title": "權限測試", "course_ids": ["prog"]})
    sid = r["id"]
    s, r = await call("POST", f"/api/submissions/{sid}/review?action=approve&token=wrong")
    record("T10", "管理員密碼錯誤", s == 403, f"HTTP {s} {r}")

    # T4 同學期修先修不算：電子學二與類比積體電路設計排在同一學期
    s, r = await call("POST", "/api/plans/check", {
        "completed_course_ids": ["calc1", "calc2", "phys1", "phys2", "circuit", "elec1"],
        "semesters": [{"label": "大三上", "term": "上", "course_ids": ["elec2", "analogic"]}],
    })
    same = [i for i in r["semesters"][0]["issues"] if i["kind"] == "prerequisite" and "同學期修習不算先修" in i["message"]]
    record("T4", "同學期修先修不算", s == 200 and same, same[0]["message"] if same else "無含「同學期修習不算先修」的訊息")

    # T13 不存在的課程 / 路徑 → 404
    s1, r1 = await call("GET", "/api/courses/nope")
    s2, r2 = await call("GET", "/api/paths/nope")
    record("T13", "不存在的課程與路徑", s1 == 404 and s2 == 404, f"HTTP {s1} {r1['detail']}；HTTP {s2} {r2['detail']}")

    # T14 投稿含不存在課號 → 400
    s, r = await call("POST", "/api/submissions", {"author": "ms3", "title": "壞資料", "course_ids": ["prog", "ghost"]})
    record("T14", "投稿含不存在課號", s == 400, f"HTTP {s} {r['detail']}")

    # T15 缺少必要欄位 → 422（Pydantic 驗證）
    s, r = await call("POST", "/api/plans", {"name": "沒有 owner"})
    record("T15", "缺少必要欄位", s == 422, f"HTTP {s} {r['detail'][0]['loc'] if s == 422 else r}")

    # T16 計畫 CRUD：新增 → 更新 → 讀取 → 刪除，並直接查 SQLite 驗證
    s, p = await call("POST", "/api/plans", {"owner": "ms3", "name": "原計畫", "path_id": "analog-ic",
                                             "completed_course_ids": ["calc1"],
                                             "semesters": [{"label": "大二上", "term": "上", "course_ids": ["elec1"]}]})
    pid = p["id"]
    s2, p2 = await call("PUT", f"/api/plans/{pid}", {"owner": "ms3", "name": "改名後", "path_id": "analog-ic",
                                                     "completed_course_ids": ["calc1"],
                                                     "semesters": [{"label": "大二上", "term": "上", "course_ids": ["elec1", "em1"]}]})
    con = sqlite3.connect(TEST_DB)
    row = con.execute("SELECT id, owner, name, semesters FROM plans WHERE id=?", (pid,)).fetchone()
    s3, _ = await call("DELETE", f"/api/plans/{pid}?owner=ms3")
    gone = con.execute("SELECT COUNT(*) FROM plans WHERE id=?", (pid,)).fetchone()[0]
    con.close()
    record("T16", "計畫新增 / 更新 / 刪除與資料庫驗證",
           s == 201 and s2 == 200 and p2["name"] == "改名後" and row and row[2] == "改名後" and s3 == 204 and gone == 0,
           f"POST {s} id={pid}；PUT {s2}；SQLite 列：{row}；DELETE {s3}；刪除後列數 {gone}")

    # T17 以別人的暱稱更新 / 刪除 → 404
    s, p = await call("POST", "/api/plans", {"owner": "alice", "name": "alice 的計畫",
                                             "semesters": [{"label": "大二上", "term": "上", "course_ids": []}]})
    s2, r2 = await call("PUT", f"/api/plans/{p['id']}", {"owner": "bob", "name": "劫持",
                                                         "semesters": [{"label": "大二上", "term": "上", "course_ids": []}]})
    s3, _ = await call("DELETE", f"/api/plans/{p['id']}?owner=bob")
    record("T17", "非擁有者更新 / 刪除計畫", s2 == 404 and s3 == 404, f"PUT {s2}、DELETE {s3}")

    # T18 重複修課警告：已修的課再排入
    s, r = await call("POST", "/api/plans/check", {
        "completed_course_ids": ["calc1"],
        "semesters": [{"label": "大二上", "term": "上", "course_ids": ["calc1", "prog", "linalg", "dsa"]}],
    })
    dup = [i for i in r["semesters"][0]["issues"] if i["kind"] == "duplicate"]
    record("T18", "重複修課警告", s == 200 and dup, dup[0]["message"] if dup else "無 duplicate 警告")

    # T19 學分下限警告
    s, r = await call("POST", "/api/plans/check", {
        "completed_course_ids": [],
        "semesters": [{"label": "大二上", "term": "上", "course_ids": ["prog"]}],
    })
    low = [i for i in r["semesters"][0]["issues"] if i["kind"] == "credits" and i["level"] == "warning"]
    record("T19", "學分下限警告", s == 200 and low, low[0]["message"] if low else "無警告")

    # T20 空白目標 → 回傳全部 5 條路徑（不報錯）
    s, r = await call("GET", "/api/paths?q=")
    record("T20", "空白目標查詢", s == 200 and len(r) == 5, f"HTTP {s}，{len(r)} 條路徑")

    # T21 收藏切換：加入 → 再按一次取消
    s1, r1 = await call("POST", "/api/favorites", {"owner": "ms3", "target_type": "path", "target_id": "analog-ic"})
    s2, r2 = await call("POST", "/api/favorites", {"owner": "ms3", "target_type": "path", "target_id": "analog-ic"})
    s3, r3 = await call("GET", "/api/favorites?owner=ms3")
    record("T21", "收藏切換", s1 == 200 and s2 == 200 and s3 == 200 and len(r3) == 0,
           f"第一次 {r1}；第二次 {r2}；最後收藏數 {len(r3)}")

    # T22 留言後投稿頁可讀到留言
    s, r = await call("POST", f"/api/submissions/{sid}/review?action=approve&token=ntu-admin")
    s1, r1 = await call("POST", f"/api/submissions/{sid}/comments", {"author": "ms3", "text": "推"})
    s2, subs = await call("GET", "/api/submissions")
    mine = [x for x in subs if x["id"] == sid]
    record("T22", "留言與公開列表整合", s1 == 201 and mine and len(mine[0]["comments"]) == 1,
           f"留言 HTTP {s1}；公開列表中該投稿留言數 {len(mine[0]['comments']) if mine else 'N/A'}")

    # T23 審核 action 非法 → 400
    s, r = await call("POST", f"/api/submissions/{sid}/review?action=delete&token=ntu-admin")
    record("T23", "非法審核動作", s == 400, f"HTTP {s} {r['detail']}")

    passed = sum(1 for x in RESULTS if x[2])
    print(f"\n{passed}/{len(RESULTS)} PASS")
    return RESULTS


if __name__ == "__main__":
    res = asyncio.run(main())
    if not all(x[2] for x in res):
        raise SystemExit(1)
