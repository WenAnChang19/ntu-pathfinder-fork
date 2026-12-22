"""推薦、檢查與排課邏輯。

- search_paths: 以關鍵字將使用者輸入的目標對應到人工確認的學習路徑。
- check_plan: 衝堂、學分上下限、先修條件、開課學期、課業負擔檢查。
- suggest_schedule: 依路徑與已修課程，貪婪式地將課程安排到未來學期。
"""
from __future__ import annotations

from itertools import combinations

DAY_NAMES = {1: "一", 2: "二", 3: "三", 4: "四", 5: "五", 6: "六", 7: "日"}


def slot_text(slots: list[dict]) -> str:
    if not slots:
        return "時間另訂"
    return "、".join(f"週{DAY_NAMES.get(s['day'], s['day'])} {'/'.join(str(p) for p in s['periods'])} 節" for s in slots)


# ---------------------------------------------------------------- 路徑搜尋
def search_paths(query: str, paths: list[dict]) -> list[dict]:
    """關鍵字比對計分。

    - 標題完整出現在輸入中：+10；輸入完整出現在標題中（如「類比 IC」）：+6。
    - 關鍵字命中：長度 >= 3 的字詞 +3、2 個字 +2、單字或純英文縮寫（如 ic、ai）+1；
      同一條路徑的縮寫最多只計一次，避免「IC」同時命中多條路徑時分數接近。
    - 摘要命中 +1。
    """
    q = (query or "").strip().lower()
    if not q:
        return [{"path": p, "score": 0, "matched": []} for p in paths]
    results = []
    for p in paths:
        score = 0
        matched = []
        title = p["title"].lower()
        if title in q:
            score += 10
            matched.append(p["title"])
        elif q in title:
            score += 6
            matched.append(p["title"])
        short_hit = False
        for kw in p["keywords"]:
            k = kw.lower()
            if k not in q:
                continue
            if len(k) >= 3 and not (k.isascii() and len(k) <= 3):
                score += 3
            elif len(k) == 2 and not k.isascii():
                score += 2
            else:
                if short_hit:
                    continue
                short_hit = True
                score += 1
            matched.append(kw)
        if q in p["summary"].lower():
            score += 1
        if score:
            results.append({"path": p, "score": score, "matched": sorted(set(matched))})
    results.sort(key=lambda r: -r["score"])
    return results


# ---------------------------------------------------------------- 時間衝突
def slots_overlap(a: list[dict], b: list[dict]) -> list[str]:
    hits = []
    for sa in a:
        for sb in b:
            if sa["day"] == sb["day"]:
                common = sorted(set(sa["periods"]) & set(sb["periods"]))
                if common:
                    hits.append(f"週{DAY_NAMES.get(sa['day'])} 第 {'/'.join(map(str, common))} 節")
    return hits


# ---------------------------------------------------------------- 計畫檢查
def check_plan(courses: dict[str, dict], completed: list[str], semesters: list[dict],
               min_credits: int = 12, max_credits: int = 25, workload_limit: int = 18) -> dict:
    taken_before: set[str] = set(completed)
    unknown = [cid for cid in completed if cid not in courses]
    report_semesters = []
    total_issues = {"error": 0, "warning": 0, "info": 0}

    def issue(level, kind, message, course_ids=None):
        total_issues[level] += 1
        return {"level": level, "kind": kind, "message": message, "course_ids": course_ids or []}

    for sem in semesters:
        issues = []
        ids = [cid for cid in sem.get("course_ids", []) if cid in courses]
        cs = [courses[cid] for cid in ids]
        credits = sum(c["credits"] for c in cs)
        workload = sum(c["workload"] for c in cs)
        term = sem.get("term")

        # 學分上下限
        if ids and credits < min_credits:
            issues.append(issue("warning", "credits", f"本學期僅 {credits} 學分，低於下限 {min_credits} 學分。"))
        if credits > max_credits:
            issues.append(issue("error", "credits", f"本學期 {credits} 學分，超過上限 {max_credits} 學分。"))

        # 重複修課
        for cid in ids:
            if cid in taken_before:
                issues.append(issue("warning", "duplicate", f"「{courses[cid]['name']}」已修過或已排在先前學期。", [cid]))

        # 衝堂
        for a, b in combinations(cs, 2):
            hits = slots_overlap(a["slots"], b["slots"])
            if hits:
                issues.append(issue("error", "conflict",
                                    f"「{a['name']}」與「{b['name']}」衝堂：{'、'.join(hits)}。", [a["id"], b["id"]]))

        # 先修條件 / 開課學期
        for c in cs:
            for pre in c["prerequisites"]:
                pid = pre["course_id"]
                if pid in taken_before:
                    continue
                pname = courses[pid]["name"] if pid in courses else pid
                if pre["type"] == "hard":
                    extra = "（同學期修習不算先修）" if pid in ids else ""
                    issues.append(issue("error", "prerequisite",
                                        f"「{c['name']}」需先修「{pname}」{extra}。", [c["id"], pid]))
                else:
                    issues.append(issue("warning", "prerequisite",
                                        f"「{c['name']}」建議先修「{pname}」，未修過可能較吃力。", [c["id"], pid]))
            if term and c["terms"] and term not in c["terms"]:
                issues.append(issue("warning", "term",
                                    f"「{c['name']}」通常只在{'、'.join(c['terms'])}學期開課，本學期（{term}）可能不開。", [c["id"]]))

        # 課業負擔
        if workload > workload_limit:
            issues.append(issue("warning", "workload",
                                f"本學期預估負擔指數 {workload}（上限建議 {workload_limit}），作業與實驗可能過多。"))
        heavy = [c for c in cs if c["workload"] >= 5]
        if len(heavy) >= 2:
            issues.append(issue("info", "workload",
                                f"同時修 {len(heavy)} 門負擔極重的課：{'、'.join(c['name'] for c in heavy)}。",
                                [c["id"] for c in heavy]))

        report_semesters.append({
            "label": sem.get("label", ""),
            "term": term,
            "credits": credits,
            "workload": workload,
            "issues": issues,
        })
        taken_before |= set(ids)

    return {
        "ok": total_issues["error"] == 0,
        "summary": total_issues,
        "unknown_course_ids": unknown,
        "semesters": report_semesters,
    }


# ---------------------------------------------------------------- 自動排課
def next_term(term: str) -> str:
    return "下" if term == "上" else "上"


def suggest_schedule(courses: dict[str, dict], path: dict, completed: list[str],
                     start_label: str, start_term: str, num_semesters: int = 4,
                     max_credits: int = 18, workload_limit: int = 16) -> dict:
    """依路徑階段順序，以貪婪法把尚未修過的課程填入未來學期。

    規則：硬性先修必須在更早的學期完成；不與同學期課程衝堂；不超過學分與負擔上限；
    只排在有開課的學期。排不進去的課程會回傳在 unscheduled 中並附原因。
    """
    done = set(completed)
    ordered: list[str] = []
    unknown: list[str] = []
    for st in path["stages"]:
        for cid in st["course_ids"]:
            if cid in done or cid in ordered or cid in unknown:
                continue
            if cid in courses:
                ordered.append(cid)
            else:
                unknown.append(cid)

    # 年級不依賴學期名稱：以起始學期為基準，依序推算（「下」之後進入下一年）。
    # 名稱能解析出「大X」時沿用；否則以已修學分推估起始年級（每年約 30 學分），至少大一。
    semesters = []
    term = start_term if start_term in ("上", "下") else "上"
    year_no = _parse_label(start_label)[0]
    if year_no is None:
        credits_done = sum(courses[c]["credits"] for c in completed if c in courses)
        year_no = max(1, min(4, credits_done // 30 + 1))
    label_year = year_no
    custom = _parse_label(start_label)[0] is None and bool(start_label)
    for i in range(num_semesters):
        if i > 0:
            if term == "下":
                label_year += 1
            term = next_term(term)
        label = f"{start_label} +{i}" if custom and i > 0 else (start_label if custom else f"大{_cn(label_year)}{term}")
        semesters.append({"label": label, "term": term, "year": label_year})

    # 建議年級、建議先修都是偏好。嘗試不同優先順序，避免一門選修佔走
    # 唯一時段，或因建議年級而整年漏排。所有方案都遵守硬性條件。
    required = {cid: set() for cid in ordered}
    suggested = {cid: set() for cid in ordered}
    for cid in ordered:
        for pre in courses[cid]["prerequisites"]:
            group = required if pre["type"] == "hard" else suggested
            group[cid].add(pre["course_id"])

    unlocks = {cid: sum(cid in required[other] for other in ordered) for cid in ordered}
    last_slot = {cid: max((i for i, sem in enumerate(semesters)
                           if not courses[cid]["terms"] or sem["term"] in courses[cid]["terms"]), default=-1)
                 for cid in ordered}

    def priority(cid):
        return -unlocks[cid], len(courses[cid]["terms"]) != 1

    def build(order, defer_suggested, defer_year):
        taken = done.copy()
        remaining = list(order)
        reasons = {}
        result = []
        missed = early = 0
        for i, sem in enumerate(semesters):
            credits = workload = 0
            placed = []
            for cid in remaining:
                c = courses[cid]
                if c["terms"] and sem["term"] not in c["terms"]:
                    # 保留上次有開課時的真正障礙。
                    reasons.setdefault(cid, f"請增加{'或'.join(c['terms'])}學期，規劃期間沒有開課。")
                    continue
                missing = required[cid] - taken
                if missing:
                    names = "、".join(courses.get(m, {}).get("name", m) for m in sorted(missing))
                    reasons[cid] = f"需在更早的學期修完「{names}」，請先補修或更新已修紀錄。"
                    continue
                pending = (suggested[cid] & required.keys()) - taken
                too_early = c.get("suggested_year", 1) > sem["year"]
                # 若學期不足，優先保留必要的先修鏈，末端課程等到最後一次開課才放寬。
                if pending and (defer_suggested == "always" or
                                (defer_suggested == "leaves" and not unlocks[cid] and i < last_slot[cid])):
                    names = "、".join(courses[m]["name"] for m in sorted(pending))
                    reasons[cid] = f"建議先修「{names}」，可延長規劃或手動加入。"
                    continue
                if defer_year and too_early:
                    reasons[cid] = f"建議大{_cn(c['suggested_year'])}起修習，可延長規劃或手動加入。"
                    continue
                if credits + c["credits"] > max_credits:
                    reasons[cid] = f"{sem['label']}加入後超過 {max_credits} 學分，請移動其他課程或調整上限。"
                    continue
                if workload + c["workload"] > workload_limit:
                    reasons[cid] = f"{sem['label']}加入後負擔超過 {workload_limit}，請移動其他課程或調整上限。"
                    continue
                clash = next((courses[o] for o in placed if slots_overlap(c["slots"], courses[o]["slots"])), None)
                if clash:
                    reasons[cid] = f"{sem['label']}與「{clash['name']}」衝堂，請改排其他開課學期。"
                    continue
                placed.append(cid)
                credits += c["credits"]
                workload += c["workload"]
                missed += len(pending)
                early += int(too_early)
            taken.update(placed)
            remaining = [cid for cid in remaining if cid not in taken]
            result.append({"label": sem["label"], "term": sem["term"], "course_ids": placed})
        score = (len(remaining), missed, early)
        return score, {
            "semesters": result,
            "unscheduled": [{"course_id": cid, "reason": reasons.get(cid, "請增加規劃學期。")}
                            for cid in remaining],
        }

    candidates = (build(order, prereqs, year)
                  for order in (ordered, sorted(ordered, key=priority))
                  for prereqs in ("always", "leaves", "never") for year in (True, False))
    _, best = min(candidates, key=lambda candidate: candidate[0])
    best["unscheduled"].extend({"course_id": cid, "reason": "查無課程資料，請確認課號或回報路徑錯誤。"}
                               for cid in unknown)
    return best


def _cn(n: int) -> str:
    return {1: "一", 2: "二", 3: "三", 4: "四", 5: "五", 6: "六"}.get(n, str(n))


def _parse_label(label: str) -> tuple[int | None, str]:
    """從「大二上」這類名稱解析年級與學期；解析不到年級時回傳 None，由呼叫端推算。"""
    mapping = {"一": 1, "二": 2, "三": 3, "四": 4, "五": 5, "六": 6}
    year = None
    for ch, n in mapping.items():
        if f"大{ch}" in (label or ""):
            year = n
            break
    term = "上" if "上" in (label or "") else "下"
    return year, term


def common_ground(paths: list[dict], courses: dict[str, dict]) -> dict:
    """找出多條職涯路徑的共同點。

    - core：每一條路徑都包含的課程（真正的共同基礎）
    - shared：至少兩條路徑包含的課程，依出現次數排序，附上出現在哪些路徑
    - shared_skills：不同路徑中，課程有重疊的能力項目（例如「電路分析」與「電路與電子學」）
    - overlap：兩兩路徑的共同課程數與重疊率（Jaccard）
    """
    def ids_of(p):
        seen = []
        for st in p["stages"]:
            for cid in st["course_ids"]:
                if cid in courses and cid not in seen:
                    seen.append(cid)
        return seen

    sets = {p["id"]: ids_of(p) for p in paths}
    titles = {p["id"]: p["title"] for p in paths}
    order = [p["id"] for p in paths]

    counts: dict[str, list[str]] = {}
    for pid in order:
        for cid in sets[pid]:
            counts.setdefault(cid, []).append(pid)

    def info(cid):
        c = courses[cid]
        return {"id": cid, "name": c["name"], "code": c["code"], "credits": c["credits"], "level": c["level"],
                "workload": c["workload"], "suggested_year": c["suggested_year"], "department": c["department"],
                "path_ids": counts[cid], "path_count": len(counts[cid])}

    shared = sorted((cid for cid, ps in counts.items() if len(ps) >= 2),
                    key=lambda cid: (-len(counts[cid]), courses[cid]["suggested_year"], courses[cid]["code"]))
    core = [cid for cid in shared if len(counts[cid]) == len(order)]

    shared_skills = []
    for i, a in enumerate(paths):
        for b in paths[i + 1:]:
            for sa in a["skills"]:
                for sb in b["skills"]:
                    both = [c for c in sa["course_ids"] if c in sb["course_ids"] and c in courses]
                    if both:
                        shared_skills.append({
                            "a": {"path_id": a["id"], "skill": sa["name"]},
                            "b": {"path_id": b["id"], "skill": sb["name"]},
                            "courses": [{"id": c, "name": courses[c]["name"]} for c in both],
                        })
    shared_skills.sort(key=lambda x: -len(x["courses"]))

    overlap = []
    for i, a in enumerate(order):
        for b in order[i + 1:]:
            sa, sb = set(sets[a]), set(sets[b])
            inter = sa & sb
            overlap.append({"a": a, "b": b, "common": len(inter),
                            "common_credits": sum(courses[c]["credits"] for c in inter),
                            "jaccard": round(len(inter) / len(sa | sb), 2) if sa | sb else 0})

    core_credits = sum(courses[c]["credits"] for c in core)
    return {
        "paths": [{"id": pid, "title": titles[pid], "course_count": len(sets[pid]),
                   "total_credits": sum(courses[c]["credits"] for c in sets[pid]),
                   "unique": [info(c) for c in sets[pid] if len(counts[c]) == 1]} for pid in order],
        "core": [info(c) for c in core],
        "core_credits": core_credits,
        "shared": [info(c) for c in shared],
        "shared_skills": shared_skills[:30],
        "overlap": overlap,
    }
