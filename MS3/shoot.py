"""Capture MS3 evidence screenshots with Playwright driving the installed Edge."""
import json, sys, time, urllib.request, sqlite3
from playwright.sync_api import sync_playwright

OUT = sys.argv[1]
FRONT = "http://localhost:5173"
BACK = "http://localhost:8000"


def wait(url, tries=60):
    for _ in range(tries):
        try:
            urllib.request.urlopen(url, timeout=2)
            return True
        except Exception:
            time.sleep(1)
    return False


assert wait(BACK + "/api/meta"), "backend not up"
assert wait(FRONT + "/"), "frontend not up"

state = {
    "owner": "ms3demo",
    "planName": "類比 IC 四學期計畫",
    "planId": None,
    "pathId": "analog-ic",
    "completed": ["calc1", "calc2", "phys1", "phys2", "circuit", "linalg"],
    "semesters": [
        {"label": "大二上", "term": "上", "course_ids": ["elec1", "em1", "analogic", "prob"]},
        {"label": "大二下", "term": "下", "course_ids": ["elec2", "eleclab", "signal"]},
    ],
    "settings": {"min_credits": 12, "max_credits": 25, "workload_limit": 18},
}

with sync_playwright() as p:
    browser = p.chromium.launch(channel="msedge", headless=True)
    ctx = browser.new_context(viewport={"width": 1280, "height": 1400}, device_scale_factor=1, locale="zh-TW")
    page = ctx.new_page()
    page.goto(FRONT + "/planner")
    page.evaluate("s => localStorage.setItem('ntu-pathfinder-planner', JSON.stringify(s))", state)
    page.goto(FRONT + "/planner")
    page.wait_for_timeout(2500)
    page.screenshot(path=f"{OUT}/10-planner-check.png")
    print("shot 10")

    # save to server, then show the saved plan list
    page.get_by_role("button", name="儲存到伺服器").click()
    page.wait_for_timeout(2000)
    page.screenshot(path=f"{OUT}/11-plan-saved.png")
    print("shot 11")

    # a course detail page with the planner state (shows 已修 / 已排 badges)
    page.goto(FRONT + "/paths/analog-ic")
    page.wait_for_timeout(2500)
    page.screenshot(path=f"{OUT}/12-path-map-progress.png")
    print("shot 12")

    page.goto(BACK + "/docs")
    page.wait_for_timeout(2500)
    page.screenshot(path=f"{OUT}/13-api-docs.png")
    print("shot 13")

    page.goto(BACK + "/api/plans?owner=ms3demo")
    page.wait_for_timeout(1000)
    page.screenshot(path=f"{OUT}/14-api-plans-json.png")
    print("shot 14")
    browser.close()

con = sqlite3.connect(r"c:\Users\edwin\Desktop\Junior1\web\final_project\backend\pathfinder.db")
rows = con.execute("SELECT id, owner, name, path_id, completed_course_ids, semesters, created_at, updated_at FROM plans WHERE owner='ms3demo'").fetchall()
print(json.dumps(rows, ensure_ascii=False, indent=1))
print("tables:", con.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall())
for t in ["courses", "paths", "reviews", "plans", "submissions", "favorites"]:
    print(t, con.execute(f"SELECT COUNT(*) FROM {t}").fetchone()[0])
