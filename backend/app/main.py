"""NTU PathFinder 後端 API（FastAPI）。

啟動：
    cd backend
    .venv\\Scripts\\uvicorn app.main:app --reload --port 8000
API 文件：http://localhost:8000/docs
"""
from __future__ import annotations

import hashlib
import os
import secrets
from datetime import datetime

from pathlib import Path

from fastapi import Depends, FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import func, inspect, select, text
from sqlalchemy.orm import Session

from . import models, schemas, seed_data, services
from .database import Base, SessionLocal, engine, get_db

ADMIN_TOKEN = os.getenv("ADMIN_TOKEN", "ntu-admin")

app = FastAPI(title="NTU PathFinder API", version="0.1.0",
              description="台大學生個人化學習地圖：學習路徑推薦、課程資訊、個人化排課與路徑投稿。")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


# ---------------------------------------------------------------- 啟動與種子資料
def seed(db: Session) -> None:
    """課程與路徑每次啟動都以種子資料為準（人工維護的資料庫）；評價 / 投稿只在第一次建立。"""
    for c in seed_data.COURSES:
        db.merge(models.Course(**c))
    for p in seed_data.PATHS:
        db.merge(models.Path(**p))
    if db.scalar(select(func.count()).select_from(models.Review)) == 0:
        for r in seed_data.SEED_REVIEWS:
            db.add(models.Review(**r))
    if db.scalar(select(func.count()).select_from(models.Submission)) == 0:
        for s in seed_data.SEED_SUBMISSIONS:
            db.add(models.Submission(**s))
    for sec in seed_data.SECTIONS:
        db.merge(models.Section(**sec))
    if db.scalar(select(func.count()).select_from(models.Review).where(models.Review.section_serial.is_not(None))) == 0:
        for r in seed_data.SEED_SECTION_REVIEWS:
            db.add(models.Review(**r))
    else:
        # 舊版種子評價中的「甲/乙/丙老師」同步更新為實際授課教師姓名
        replacements = {"32102": ("乙老師", "林致廷老師"), "32103": ("丙老師", "張子璿老師"), "21001": ("甲老師", "朱樺老師")}
        for rev in db.scalars(select(models.Review).where(models.Review.section_serial.in_(replacements))):
            old, new = replacements[rev.section_serial]
            if old in rev.comment:
                rev.comment = rev.comment.replace(old, new)
    if db.scalar(select(func.count()).select_from(models.Post)) == 0:
        for p in seed_data.SEED_POSTS:
            thread = models.Post(**{k: v for k, v in p.items() if k != "replies"})
            db.add(thread)
            db.flush()
            for rep in p["replies"]:
                db.add(models.Post(course_id=thread.course_id, parent_id=thread.id, **rep))
    db.commit()


def migrate() -> None:
    """create_all 不會替既有資料表加欄位；舊資料庫在這裡補上新欄位。"""
    cols = {c["name"] for c in inspect(engine).get_columns("reviews")}
    if "section_serial" not in cols:
        with engine.begin() as conn:
            conn.execute(text("ALTER TABLE reviews ADD COLUMN section_serial VARCHAR(16)"))


@app.on_event("startup")
def on_startup() -> None:
    Base.metadata.create_all(bind=engine)
    migrate()
    with SessionLocal() as db:
        seed(db)


# ---------------------------------------------------------------- 工具
def course_dict(c: models.Course) -> dict:
    return {col.name: getattr(c, col.name) for col in models.Course.__table__.columns}


def path_dict(p: models.Path) -> dict:
    return {col.name: getattr(p, col.name) for col in models.Path.__table__.columns}


def optional_viewer(x_token: str | None = Header(default=None), x_client_id: str | None = Header(default=None),
                    db: Session = Depends(get_db)) -> str | None:
    """按讚用的身分：登入時用帳號，否則用瀏覽器產生的識別碼；兩者都沒有回 None。"""
    if x_token:
        u = db.scalar(select(models.User).where(models.User.token == x_token))
        if u:
            return f"user:{u.username}"
    if x_client_id and 8 <= len(x_client_id) <= 64:
        return f"anon:{x_client_id}"
    return None


def like_info(db: Session, target_type: str, target_ids: list[str], viewer: str | None) -> dict[str, dict]:
    """一次查出多個目標的讚數與「我是否按過」。"""
    out = {tid: {"likes": 0, "liked": False} for tid in target_ids}
    if not target_ids:
        return out
    rows = db.execute(select(models.Like.target_id, func.count()).where(
        models.Like.target_type == target_type, models.Like.target_id.in_(target_ids))
        .group_by(models.Like.target_id)).all()
    for tid, n in rows:
        out[tid]["likes"] = n
    if viewer:
        for tid in db.scalars(select(models.Like.target_id).where(
                models.Like.owner == viewer, models.Like.target_type == target_type,
                models.Like.target_id.in_(target_ids))):
            out[tid]["liked"] = True
    return out


def review_dict(r: models.Review) -> dict:
    return {"id": r.id, "course_id": r.course_id, "author": r.author, "rating": r.rating,
            "workload": r.workload, "comment": r.comment, "semester": r.semester,
            "section_serial": r.section_serial, "created_at": r.created_at.isoformat(timespec="minutes")}


def plan_dict(p: models.Plan) -> dict:
    return {"id": p.id, "owner": p.owner, "name": p.name, "path_id": p.path_id,
            "completed_course_ids": p.completed_course_ids, "semesters": p.semesters,
            "settings": p.settings, "created_at": p.created_at.isoformat(timespec="minutes"),
            "updated_at": p.updated_at.isoformat(timespec="minutes")}


def submission_dict(s: models.Submission) -> dict:
    return {"id": s.id, "author": s.author, "title": s.title, "goal": s.goal,
            "description": s.description, "course_ids": s.course_ids, "status": s.status,
            "likes": s.likes, "comments": s.comments,
            "created_at": s.created_at.isoformat(timespec="minutes")}


def all_courses(db: Session) -> dict[str, dict]:
    return {c.id: course_dict(c) for c in db.scalars(select(models.Course))}


def get_course_or_404(db: Session, course_id: str) -> models.Course:
    c = db.get(models.Course, course_id)
    if not c:
        raise HTTPException(404, "找不到課程")
    return c


def get_path_or_404(db: Session, path_id: str) -> models.Path:
    p = db.get(models.Path, path_id)
    if not p:
        raise HTTPException(404, "找不到學習路徑")
    return p


def course_stats(db: Session) -> dict[str, dict]:
    rows = db.execute(
        select(models.Review.course_id, func.count(), func.avg(models.Review.rating), func.avg(models.Review.workload))
        .group_by(models.Review.course_id)
    ).all()
    return {cid: {"review_count": n, "avg_rating": round(float(r), 1), "avg_workload": round(float(w), 1)}
            for cid, n, r, w in rows}


# ---------------------------------------------------------------- 課程
@app.get("/api/meta")
def meta():
    return {"name": "NTU PathFinder", "data_updated_at": seed_data.UPDATED,
            "data_source": seed_data.SOURCE, "data_source_url": seed_data.SOURCE_URL,
            "departments": sorted({c["department"] for c in seed_data.COURSES})}


@app.get("/api/courses")
def list_courses(q: str = "", department: str = "", level: str = "", term: str = "",
                 db: Session = Depends(get_db)):
    stats = course_stats(db)
    section_counts = dict(db.execute(select(models.Section.course_id, func.count())
                                     .group_by(models.Section.course_id)).all())
    out = []
    ql = q.strip().lower()
    for c in db.scalars(select(models.Course).order_by(models.Course.suggested_year, models.Course.code)):
        if department and department not in c.department:
            continue
        if level and c.level != level:
            continue
        if term and term not in c.terms:
            continue
        if ql and not (ql in c.name.lower() or ql in c.name_en.lower() or ql in c.code.lower()
                       or ql in c.instructor.lower() or ql in c.description.lower()):
            continue
        d = course_dict(c)
        d["slot_text"] = services.slot_text(c.slots)
        d["section_count"] = max(1, section_counts.get(c.id, 0))
        d.update(stats.get(c.id, {"review_count": 0, "avg_rating": None, "avg_workload": None}))
        out.append(d)
    return out


@app.get("/api/courses/{course_id}")
def get_course(course_id: str, viewer: str | None = Depends(optional_viewer), db: Session = Depends(get_db)):
    c = get_course_or_404(db, course_id)
    courses = all_courses(db)
    d = course_dict(c)
    d["slot_text"] = services.slot_text(c.slots)
    d["prerequisite_courses"] = [
        {**pre, "name": courses[pre["course_id"]]["name"], "code": courses[pre["course_id"]]["code"]}
        for pre in c.prerequisites if pre["course_id"] in courses
    ]
    d["unlocks"] = [
        {"course_id": o["id"], "name": o["name"], "code": o["code"],
         "type": next(p["type"] for p in o["prerequisites"] if p["course_id"] == c.id)}
        for o in courses.values() if any(p["course_id"] == c.id for p in o["prerequisites"])
    ]
    d["in_paths"] = [
        {"path_id": p.id, "title": p.title}
        for p in db.scalars(select(models.Path))
        if any(c.id in st["course_ids"] for st in p.stages)
    ]
    reviews = db.scalars(select(models.Review).where(models.Review.course_id == c.id)
                         .order_by(models.Review.created_at.desc())).all()
    likes = like_info(db, "review", [str(r.id) for r in reviews], viewer)
    d["reviews"] = [{**review_dict(r), **likes[str(r.id)]} for r in reviews]
    d["section_count"] = len(sections_of(db, c))
    d["thread_count"] = db.scalar(select(func.count()).select_from(models.Post).where(
        models.Post.course_id == c.id, models.Post.parent_id.is_(None))) or 0
    d.update(course_stats(db).get(c.id, {"review_count": 0, "avg_rating": None, "avg_workload": None}))
    return d


@app.post("/api/courses/{course_id}/reviews", status_code=201)
def add_review(course_id: str, body: schemas.ReviewIn, db: Session = Depends(get_db)):
    get_course_or_404(db, course_id)
    if body.section_serial:
        sec = db.get(models.Section, body.section_serial)
        if not sec or sec.course_id != course_id:
            raise HTTPException(400, "流水號不屬於這門課")
    r = models.Review(course_id=course_id, **body.model_dump())
    db.add(r)
    db.commit()
    db.refresh(r)
    return {**review_dict(r), "likes": 0, "liked": False}


# ---------------------------------------------------------------- 同課號不同老師（流水號比對）
def section_dict(s: models.Section) -> dict:
    d = {col.name: getattr(s, col.name) for col in models.Section.__table__.columns}
    d["slot_text"] = services.slot_text(s.slots)
    return d


def sections_of(db: Session, c: models.Course) -> list[dict]:
    """課程的所有開課班次；沒有整理班次資料的課，以課程本身的教師與時段當作唯一一班。"""
    rows = db.scalars(select(models.Section).where(models.Section.course_id == c.id)
                      .order_by(models.Section.class_no)).all()
    if rows:
        return [section_dict(s) for s in rows]
    return [{"serial": None, "course_id": c.id, "class_no": "01", "instructor": c.instructor,
             "term": "、".join(c.terms), "slots": c.slots, "slot_text": services.slot_text(c.slots),
             "capacity": 0, "language": "中文", "grading": [], "teaching_style": "", "workload": c.workload,
             "note": "此課程尚未整理各班資料", "updated_at": c.updated_at}]


@app.get("/api/courses/{course_id}/sections")
def course_sections(course_id: str, db: Session = Depends(get_db)):
    """同一課號的各班（各流水號）並排比較：時段、評分方式、負擔與學生評價。"""
    c = get_course_or_404(db, course_id)
    secs = sections_of(db, c)
    rows = db.execute(
        select(models.Review.section_serial, func.count(), func.avg(models.Review.rating), func.avg(models.Review.workload))
        .where(models.Review.course_id == c.id, models.Review.section_serial.is_not(None))
        .group_by(models.Review.section_serial)).all()
    stats = {serial: {"review_count": n, "avg_rating": round(float(r), 1), "avg_workload": round(float(w), 1)}
             for serial, n, r, w in rows}
    for s in secs:
        s.update(stats.get(s["serial"], {"review_count": 0, "avg_rating": None, "avg_workload": None}))
        s["exam_weight"] = sum(g["weight"] for g in s["grading"] if "考" in g["item"])
    highlights = []
    if len(secs) > 1:
        def pick(label, key, best):
            cands = [s for s in secs if s.get(key) is not None]
            if cands:
                s = best(cands, key=lambda x: x[key])
                highlights.append({"label": label, "serial": s["serial"], "instructor": s["instructor"], "value": s[key]})
        pick("學生評價最高", "avg_rating", max)
        pick("負擔最輕", "workload", min)
        pick("考試佔比最低", "exam_weight", min)
        pick("名額最多", "capacity", max)
    return {"course": {"id": c.id, "code": c.code, "name": c.name, "credits": c.credits},
            "sections": secs, "highlights": highlights}


@app.get("/api/sections/{serial}")
def get_section(serial: str, db: Session = Depends(get_db)):
    s = db.get(models.Section, serial)
    if not s:
        raise HTTPException(404, "找不到此流水號")
    c = get_course_or_404(db, s.course_id)
    d = section_dict(s)
    d["course"] = {"id": c.id, "code": c.code, "name": c.name, "credits": c.credits}
    d["siblings"] = [{"serial": x.serial, "class_no": x.class_no, "instructor": x.instructor}
                     for x in db.scalars(select(models.Section).where(models.Section.course_id == c.id))
                     if x.serial != s.serial]
    return d


# ---------------------------------------------------------------- 課程討論串
POST_TAGS = ["討論", "問題", "心得", "資源", "徵組員"]


def post_dict(p: models.Post) -> dict:
    return {"id": p.id, "course_id": p.course_id, "parent_id": p.parent_id, "section_serial": p.section_serial,
            "tag": p.tag, "author": p.author, "title": p.title, "body": p.body,
            "created_at": p.created_at.isoformat(timespec="minutes"),
            "last_activity_at": p.last_activity_at.isoformat(timespec="minutes")}


def thread_out(db: Session, thread: models.Post, viewer: str | None) -> dict:
    replies = db.scalars(select(models.Post).where(models.Post.parent_id == thread.id)
                         .order_by(models.Post.created_at, models.Post.id)).all()
    likes = like_info(db, "post", [str(thread.id)] + [str(r.id) for r in replies], viewer)
    d = {**post_dict(thread), **likes[str(thread.id)]}
    d["replies"] = [{**post_dict(r), **likes[str(r.id)]} for r in replies]
    d["reply_count"] = len(replies)
    return d


@app.get("/api/courses/{course_id}/threads")
def list_threads(course_id: str, sort: str = "latest", tag: str = "", section: str = "",
                 viewer: str | None = Depends(optional_viewer), db: Session = Depends(get_db)):
    get_course_or_404(db, course_id)
    q = select(models.Post).where(models.Post.course_id == course_id, models.Post.parent_id.is_(None))
    if tag:
        q = q.where(models.Post.tag == tag)
    if section:
        q = q.where(models.Post.section_serial == section)
    out = [thread_out(db, t, viewer) for t in db.scalars(q.order_by(models.Post.last_activity_at.desc(), models.Post.id.desc()))]
    if sort == "popular":
        out.sort(key=lambda t: (t["likes"], t["reply_count"]), reverse=True)
    return out


@app.post("/api/courses/{course_id}/threads", status_code=201)
def create_thread(course_id: str, body: schemas.ThreadIn, viewer: str | None = Depends(optional_viewer),
                  db: Session = Depends(get_db)):
    get_course_or_404(db, course_id)
    if body.tag not in POST_TAGS:
        raise HTTPException(400, f"分類必須是：{'、'.join(POST_TAGS)}")
    if body.section_serial:
        sec = db.get(models.Section, body.section_serial)
        if not sec or sec.course_id != course_id:
            raise HTTPException(400, "流水號不屬於這門課")
    t = models.Post(course_id=course_id, **body.model_dump())
    db.add(t)
    db.commit()
    db.refresh(t)
    return thread_out(db, t, viewer)


@app.get("/api/threads/{thread_id}")
def get_thread(thread_id: int, viewer: str | None = Depends(optional_viewer), db: Session = Depends(get_db)):
    t = db.get(models.Post, thread_id)
    if not t or t.parent_id is not None:
        raise HTTPException(404, "找不到討論串")
    return thread_out(db, t, viewer)


@app.post("/api/threads/{thread_id}/replies", status_code=201)
def reply_thread(thread_id: int, body: schemas.ReplyIn, viewer: str | None = Depends(optional_viewer),
                 db: Session = Depends(get_db)):
    t = db.get(models.Post, thread_id)
    if not t or t.parent_id is not None:
        raise HTTPException(404, "找不到討論串")
    db.add(models.Post(course_id=t.course_id, parent_id=t.id, author=body.author, body=body.body))
    t.last_activity_at = datetime.now()
    db.commit()
    return thread_out(db, t, viewer)


# ---------------------------------------------------------------- 按讚（評價、討論、投稿共用）
LIKE_TARGETS = {"review": models.Review, "post": models.Post, "submission": models.Submission}


@app.post("/api/likes")
def toggle_like(body: schemas.LikeIn, viewer: str | None = Depends(optional_viewer), db: Session = Depends(get_db)):
    """按一次讚、再按一次收回；同一帳號（或同一瀏覽器）對同一目標只算一次。"""
    if not viewer:
        raise HTTPException(400, "缺少身分：請登入或帶 X-Client-Id 標頭")
    model = LIKE_TARGETS.get(body.target_type)
    if not model:
        raise HTTPException(400, "target_type 必須是 review / post / submission")
    try:
        target = db.get(model, int(body.target_id))
    except ValueError:
        target = None
    if not target or (body.target_type == "submission" and target.status != "approved"):
        raise HTTPException(404, "找不到按讚對象")
    existing = db.scalar(select(models.Like).where(
        models.Like.owner == viewer, models.Like.target_type == body.target_type,
        models.Like.target_id == body.target_id))
    if existing:
        db.delete(existing)
    else:
        db.add(models.Like(owner=viewer, target_type=body.target_type, target_id=body.target_id))
    db.flush()
    count = db.scalar(select(func.count()).select_from(models.Like).where(
        models.Like.target_type == body.target_type, models.Like.target_id == body.target_id)) or 0
    if body.target_type == "submission":
        # 投稿的 likes 欄位 = 種子資料的初始讚數 + 真實按讚紀錄
        target.likes = max(0, target.likes + (-1 if existing else 1))
        count = target.likes
    db.commit()
    return {"target_type": body.target_type, "target_id": body.target_id, "liked": not existing, "likes": count}


# ---------------------------------------------------------------- 學習路徑
@app.get("/api/paths")
def list_paths(q: str = "", db: Session = Depends(get_db)):
    paths = [path_dict(p) for p in db.scalars(select(models.Path))]
    results = services.search_paths(q, paths)
    courses = all_courses(db)
    out = []
    for r in results:
        p = r["path"]
        ids = {cid for st in p["stages"] for cid in st["course_ids"]}
        out.append({
            "id": p["id"], "title": p["title"], "category": p["category"], "summary": p["summary"],
            "keywords": p["keywords"], "course_count": len(ids),
            "total_credits": sum(courses[c]["credits"] for c in ids if c in courses),
            "skill_count": len(p["skills"]), "score": r["score"], "matched": r["matched"],
            "updated_at": p["updated_at"], "verified_by": p["verified_by"],
        })
    return out


@app.get("/api/paths/common")
def paths_common(ids: str = "", db: Session = Depends(get_db)):
    """多條職涯路徑的共同點：每條都要的課、多數路徑共用的課、共用能力與兩兩重疊度。ids 留空 = 全部路徑。"""
    all_paths = list(db.scalars(select(models.Path)))
    wanted = [i for i in ids.split(",") if i] if ids else [p.id for p in all_paths]
    by_id = {p.id: p for p in all_paths}
    missing = [i for i in wanted if i not in by_id]
    if missing:
        raise HTTPException(404, f"找不到學習路徑：{', '.join(missing)}")
    wanted = list(dict.fromkeys(wanted))
    if len(wanted) < 2:
        raise HTTPException(400, "至少選擇兩條路徑")
    courses = all_courses(db)
    return services.common_ground([path_dict(by_id[i]) for i in wanted], courses)


@app.get("/api/paths/{path_id}")
def get_path(path_id: str, db: Session = Depends(get_db)):
    p = get_path_or_404(db, path_id)
    courses = all_courses(db)
    stats = course_stats(db)
    d = path_dict(p)
    ids = []
    for st in p.stages:
        for cid in st["course_ids"]:
            if cid in courses and cid not in ids:
                ids.append(cid)
    for sk in p.skills:
        for cid in sk["course_ids"]:
            if cid in courses and cid not in ids:
                ids.append(cid)
    d["courses"] = []
    for cid in ids:
        c = dict(courses[cid])
        c["slot_text"] = services.slot_text(c["slots"])
        c.update(stats.get(cid, {"review_count": 0, "avg_rating": None, "avg_workload": None}))
        d["courses"].append(c)
    id_set = set(ids)
    d["edges"] = [
        {"source": pre["course_id"], "target": cid, "type": pre["type"]}
        for cid in ids for pre in courses[cid]["prerequisites"] if pre["course_id"] in id_set
    ]
    d["total_credits"] = sum(courses[c]["credits"] for c in ids)
    d["related_paths"] = [{"id": rp.id, "title": rp.title}
                          for rid in p.related_path_ids if (rp := db.get(models.Path, rid))]
    d["favorite_count"] = db.scalar(
        select(func.count()).select_from(models.Favorite)
        .where(models.Favorite.target_type == "path", models.Favorite.target_id == p.id)) or 0
    return d


@app.get("/api/paths/{path_id}/compare/{other_id}")
def compare_paths(path_id: str, other_id: str, db: Session = Depends(get_db)):
    a = get_path_or_404(db, path_id)
    b = get_path_or_404(db, other_id)
    courses = all_courses(db)

    def ids_of(p):
        return [cid for st in p.stages for cid in st["course_ids"] if cid in courses]

    ia, ib = ids_of(a), ids_of(b)
    common = [c for c in ia if c in ib]
    only_a = [c for c in ia if c not in ib]
    only_b = [c for c in ib if c not in ia]

    def info(cids):
        return [{"id": c, "name": courses[c]["name"], "code": courses[c]["code"], "credits": courses[c]["credits"],
                 "level": courses[c]["level"], "workload": courses[c]["workload"]} for c in cids]

    return {
        "a": {"id": a.id, "title": a.title, "total_credits": sum(courses[c]["credits"] for c in ia),
              "skills": [s["name"] for s in a.skills]},
        "b": {"id": b.id, "title": b.title, "total_credits": sum(courses[c]["credits"] for c in ib),
              "skills": [s["name"] for s in b.skills]},
        "common": info(common), "only_a": info(only_a), "only_b": info(only_b),
    }


# ---------------------------------------------------------------- 排課

# ---------------------------------------------------------------- 帳號與登入
def hash_password(password: str, salt: str | None = None) -> str:
    salt = salt or secrets.token_hex(8)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt.encode(), 100_000).hex()
    return f"{salt}${digest}"


def verify_password(password: str, stored: str) -> bool:
    salt, _ = stored.split("$", 1)
    return secrets.compare_digest(hash_password(password, salt), stored)


def current_user(x_token: str | None = Header(default=None), db: Session = Depends(get_db)) -> models.User:
    """需要登入的端點用：以 X-Token 標頭找出使用者，找不到回 401。"""
    if not x_token:
        raise HTTPException(401, "請先登入")
    u = db.scalar(select(models.User).where(models.User.token == x_token))
    if not u:
        raise HTTPException(401, "登入已失效，請重新登入")
    return u


def user_dict(u: models.User) -> dict:
    return {"username": u.username, "token": u.token}


@app.post("/api/register", status_code=201)
def register(body: schemas.AuthIn, db: Session = Depends(get_db)):
    if db.scalar(select(models.User).where(models.User.username == body.username)):
        raise HTTPException(409, "使用者名稱已被使用")
    u = models.User(username=body.username, password_hash=hash_password(body.password),
                    token=secrets.token_hex(24), last_login_at=datetime.now())
    db.add(u)
    db.commit()
    db.refresh(u)
    return user_dict(u)


@app.post("/api/login")
def login(body: schemas.AuthIn, db: Session = Depends(get_db)):
    u = db.scalar(select(models.User).where(models.User.username == body.username))
    if not u or not verify_password(body.password, u.password_hash):
        raise HTTPException(401, "帳號或密碼錯誤")
    u.token = secrets.token_hex(24)
    u.last_login_at = datetime.now()
    db.commit()
    return user_dict(u)


@app.get("/api/me")
def me(user: models.User = Depends(current_user)):
    return {"username": user.username}


@app.post("/api/logout", status_code=204)
def logout(user: models.User = Depends(current_user), db: Session = Depends(get_db)):
    user.token = None
    db.commit()


@app.post("/api/plans/check")
def check_plan(body: schemas.PlanCheckIn, db: Session = Depends(get_db)):
    return services.check_plan(all_courses(db), body.completed_course_ids,
                               [s.model_dump() for s in body.semesters],
                               body.min_credits, body.max_credits, body.workload_limit)


@app.post("/api/plans/suggest")
def suggest(body: schemas.SuggestIn, db: Session = Depends(get_db)):
    p = get_path_or_404(db, body.path_id)
    return services.suggest_schedule(all_courses(db), path_dict(p), body.completed_course_ids,
                                     body.start_label, body.start_term, body.num_semesters,
                                     body.max_credits, body.workload_limit)


@app.get("/api/plans")
def list_plans(user: models.User = Depends(current_user), db: Session = Depends(get_db)):
    rows = db.scalars(select(models.Plan).where(models.Plan.owner == user.username)
                      .order_by(models.Plan.updated_at.desc())).all()
    return [plan_dict(p) for p in rows]


@app.post("/api/plans", status_code=201)
def create_plan(body: schemas.PlanIn, user: models.User = Depends(current_user), db: Session = Depends(get_db)):
    p = models.Plan(**body.model_dump())
    p.owner = user.username
    p.semesters = [s.model_dump() for s in body.semesters]
    db.add(p)
    db.commit()
    db.refresh(p)
    return plan_dict(p)


@app.put("/api/plans/{plan_id}")
def update_plan(plan_id: int, body: schemas.PlanIn, user: models.User = Depends(current_user),
                db: Session = Depends(get_db)):
    p = db.get(models.Plan, plan_id)
    if not p or p.owner != user.username:
        raise HTTPException(404, "找不到計畫")
    for k, v in body.model_dump().items():
        if k != "owner":
            setattr(p, k, v)
    p.semesters = [s.model_dump() for s in body.semesters]
    p.updated_at = datetime.now()
    db.commit()
    db.refresh(p)
    return plan_dict(p)


@app.delete("/api/plans/{plan_id}", status_code=204)
def delete_plan(plan_id: int, user: models.User = Depends(current_user), db: Session = Depends(get_db)):
    p = db.get(models.Plan, plan_id)
    if not p or p.owner != user.username:
        raise HTTPException(404, "找不到計畫")
    db.delete(p)
    db.commit()


# ---------------------------------------------------------------- 投稿與評價
@app.get("/api/submissions")
def list_submissions(status: str = "approved", token: str = "", viewer: str | None = Depends(optional_viewer),
                     db: Session = Depends(get_db)):
    if status != "approved" and token != ADMIN_TOKEN:
        raise HTTPException(403, "需要管理員權限")
    q = select(models.Submission).order_by(models.Submission.likes.desc(), models.Submission.created_at.desc())
    if status != "all":
        q = q.where(models.Submission.status == status)
    courses = all_courses(db)
    rows = db.scalars(q).all()
    liked = like_info(db, "submission", [str(s.id) for s in rows], viewer)
    out = []
    for s in rows:
        d = submission_dict(s)
        d["liked"] = liked[str(s.id)]["liked"]
        d["courses"] = [{"id": c, "name": courses[c]["name"], "code": courses[c]["code"]}
                        for c in s.course_ids if c in courses]
        out.append(d)
    return out


@app.post("/api/submissions", status_code=201)
def create_submission(body: schemas.SubmissionIn, db: Session = Depends(get_db)):
    courses = all_courses(db)
    bad = [c for c in body.course_ids if c not in courses]
    if bad:
        raise HTTPException(400, f"課程不存在：{', '.join(bad)}")
    s = models.Submission(**body.model_dump(), status="pending")
    db.add(s)
    db.commit()
    db.refresh(s)
    return submission_dict(s)


@app.post("/api/submissions/{sid}/like")
def like_submission(sid: int, viewer: str | None = Depends(optional_viewer), db: Session = Depends(get_db)):
    """舊版端點：改為切換按讚（同一人只算一次），等同 POST /api/likes。"""
    r = toggle_like(schemas.LikeIn(target_type="submission", target_id=str(sid)), viewer, db)
    return {"id": sid, "likes": r["likes"], "liked": r["liked"]}


@app.post("/api/submissions/{sid}/comments", status_code=201)
def comment_submission(sid: int, body: schemas.CommentIn, db: Session = Depends(get_db)):
    s = db.get(models.Submission, sid)
    if not s or s.status != "approved":
        raise HTTPException(404, "找不到投稿")
    s.comments = [*s.comments, {"author": body.author, "text": body.text,
                                "created_at": datetime.now().strftime("%Y-%m-%d %H:%M")}]
    db.commit()
    return submission_dict(s)


@app.post("/api/submissions/{sid}/review")
def review_submission(sid: int, action: str, token: str, db: Session = Depends(get_db)):
    if token != ADMIN_TOKEN:
        raise HTTPException(403, "管理員密碼錯誤")
    s = db.get(models.Submission, sid)
    if not s:
        raise HTTPException(404, "找不到投稿")
    if action not in ("approve", "reject"):
        raise HTTPException(400, "action 必須是 approve 或 reject")
    s.status = "approved" if action == "approve" else "rejected"
    db.commit()
    return submission_dict(s)


# ---------------------------------------------------------------- 收藏
@app.get("/api/favorites")
def list_favorites(user: models.User = Depends(current_user), db: Session = Depends(get_db)):
    rows = db.scalars(select(models.Favorite).where(models.Favorite.owner == user.username)).all()
    return [{"target_type": f.target_type, "target_id": f.target_id} for f in rows]


@app.post("/api/favorites")
def toggle_favorite(body: schemas.FavoriteIn, user: models.User = Depends(current_user),
                    db: Session = Depends(get_db)):
    f = db.scalar(select(models.Favorite).where(
        models.Favorite.owner == user.username, models.Favorite.target_type == body.target_type,
        models.Favorite.target_id == body.target_id))
    if f:
        db.delete(f)
        favorited = False
    else:
        db.add(models.Favorite(owner=user.username, target_type=body.target_type, target_id=body.target_id))
        favorited = True
    db.commit()
    count = db.scalar(
        select(func.count()).select_from(models.Favorite)
        .where(models.Favorite.target_type == body.target_type, models.Favorite.target_id == body.target_id)) or 0
    return {"favorited": favorited, "favorite_count": count}


# ---------------------------------------------------------------- 正式部署：同一個服務提供前端靜態檔
# 執行 `npm run build` 後 frontend/dist 存在時，由 FastAPI 直接提供網頁（雲端只需部署一個服務）。
# 開發時 dist 可能不存在或過舊，仍以 Vite (5173) 為主。
FRONTEND_DIST = Path(os.getenv("FRONTEND_DIST", Path(__file__).resolve().parent.parent.parent / "frontend" / "dist"))
if (FRONTEND_DIST / "index.html").exists() and os.getenv("SERVE_FRONTEND", "1") == "1":
    app.mount("/assets", StaticFiles(directory=FRONTEND_DIST / "assets"), name="assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    def spa(full_path: str):
        candidate = FRONTEND_DIST / full_path
        if full_path and candidate.is_file():
            return FileResponse(candidate)
        return FileResponse(FRONTEND_DIST / "index.html")
