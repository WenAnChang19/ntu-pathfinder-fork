import { Setup, Recommendations } from '../components/Planning'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { api, type Course, type PathDetail as PathDetailT } from '../api'
import LearningMap from '../components/LearningMap'
import { AddToPlan, ErrorBox, Loading, StatusTag, Stars, Workload, YEAR_CN } from '../components/shared'
import { useStore } from '../store'

const narrow = window.matchMedia('(max-width: 960px)')

export default function PathDetail() {
  const { id = '' } = useParams()
  const { state, isCompleted, plannedIn, notify, loggedIn } = useStore()
  const [path, setPath] = useState<PathDetailT | null>(null)
  const [error, setError] = useState('')
  const [selected, setSelected] = useState<string | null>(null)
  const [mobile, setMobile] = useState(narrow.matches)
  useEffect(() => {
    const resize = () => setMobile(narrow.matches)
    narrow.addEventListener('change', resize)
    return () => narrow.removeEventListener('change', resize)
  }, [])
  const sheet = useRef<HTMLDialogElement>(null)
  const showCourse = (cid: string | null) => {
    setSelected(cid)
    if (!cid) return
    if (mobile) {
      sheet.current?.showModal()
      sheet.current?.scrollTo(0, 0)
    } else {
      setTab('map')
    }
  }
  const [tab, setTab] = useState<'map' | 'skills' | 'timeline'>(() => narrow.matches ? 'timeline' : 'map')
  const [fav, setFav] = useState(false)

  useEffect(() => {
    let alive = true
    setPath(null)
    setSelected(null)
    setError('')
    api.path(id)
      .then((p) => { if (alive) setPath(p) })
      .catch((e) => { if (alive) setError(e.message) })
    return () => { alive = false }
  }, [id])

  useEffect(() => {
    let alive = true
    setFav(false)
    if (!loggedIn) return
    api.favorites()
      .then((f) => { if (alive) setFav(f.some((x) => x.target_type === 'path' && x.target_id === id)) })
      .catch(() => {})
    return () => { alive = false }
  }, [loggedIn, state.owner, id])

  const byId = useMemo(() => new Map(path?.courses.map((c) => [c.id, c]) ?? []), [path])
  const selectedCourse = selected ? byId.get(selected) : undefined

  const progress = useMemo(() => {
    if (!path) return { done: 0, planned: 0, total: 0 }
    const total = path.courses.length
    const done = path.courses.filter((c) => isCompleted(c.id)).length
    const planned = path.courses.filter((c) => plannedIn(c.id) >= 0).length
    return { done, planned, total }
  }, [path, isCompleted, plannedIn])

  if (error) return <ErrorBox error={error} />
  if (!path) return <Loading />

  const toggleFav = async () => {
    if (!loggedIn) return notify('請先在右上角登入')
    try {
      const r = await api.toggleFavorite({ target_type: 'path', target_id: path.id })
      setFav(r.favorited)
      setPath((cur) => (cur ? { ...cur, favorite_count: r.favorite_count } : cur))
      notify(r.favorited ? '已收藏此路徑' : '已取消收藏')
    } catch (e) {
      notify(`收藏失敗：${(e as Error).message}`)
    }
  }

  return (
    <>
      <div className="row between mb">
        <div>
          <span className="tag primary">{path.category}</span>
          <h1 style={{ marginTop: '.3rem' }}>{path.title}</h1>
          <p className="muted" style={{ maxWidth: 760 }}>{path.summary}</p>
        </div>
        <div className="row">
          <button className="btn" onClick={toggleFav}>{fav ? '★ 已收藏' : '☆ 收藏'}{path.favorite_count ? ` (${path.favorite_count})` : ''}</button>
          <Setup className="btn accent" pathId={path.id} title="自動排課" />
        </div>
      </div>

      <Recommendations path={path} />
      <div className="grid cols-4 mb">
        <div className="card compact"><div className="tiny muted">課程數</div><b style={{ fontSize: '1.3rem' }}>{path.courses.length}</b> 門</div>
        <div className="card compact"><div className="tiny muted">建議總學分</div><b style={{ fontSize: '1.3rem' }}>{path.total_credits}</b> 學分</div>
        <div className="card compact"><div className="tiny muted">你的進度</div><b style={{ fontSize: '1.3rem' }}>{progress.done}</b> 已修 · {progress.planned} 已排入</div>
        <div className="card compact">
          <div className="tiny muted">比較其他方向</div>
          <div className="row" style={{ gap: '.3rem' }}>
            {path.related_paths.map((rp) => (
              <Link key={rp.id} to={`/compare?a=${path.id}&b=${rp.id}`} className="btn sm">vs {rp.title}</Link>
            ))}
          </div>
        </div>
      </div>

      <div className="card mb">
        <h3>這個職業在做什麼？</h3>
        <p className="small">{path.job_description}</p>
        <div className="source-note">
          ✔ {path.verified_by}　·　更新日期 {path.updated_at}　·　資料來源：
          {path.sources.map((s, i) => (
            <span key={s.url}>{i > 0 && '、'}<a href={s.url} target="_blank" rel="noreferrer">{s.title}</a></span>
          ))}
          。本路徑為示意規劃，正式選課請依課程網確認實際先修規定與開課時間。
        </div>
      </div>

      <div className="tabs path-tabs">
        <button className={tab === 'map' ? 'active' : ''} onClick={() => setTab('map')}>學習地圖</button>
        <button className={tab === 'skills' ? 'active' : ''} onClick={() => setTab('skills')}>能力拆解與推薦理由</button>
        <button className={tab === 'timeline' ? 'active' : ''} onClick={() => setTab('timeline')}>建議修課順序</button>
      </div>

      {mobile && <dialog className="course-sheet" ref={sheet} aria-label="課程詳情"
        onClick={e => { if (e.target === e.currentTarget) e.currentTarget.close() }}>
        <div>
          <div className="sheet-bar">
            <button className="btn sm" onClick={() => sheet.current?.close()}>關閉詳情</button>
          </div>
          {selectedCourse && <CoursePanel course={selectedCourse} byId={byId} />}
        </div>
      </dialog>}

      {tab === 'map' && (
        <LearningMap path={path} mobile={mobile} selectedId={selected} onSelect={showCourse}>
          {selectedCourse ? (
            <CoursePanel course={selectedCourse} byId={byId} />
          ) : (
            <div className="card">
              <h3>課程詳情</h3>
              <p className="small muted">點選地圖中的課程節點，查看學分、開課時間、先修條件、課業負擔與推薦理由，並可直接加入學期計畫。</p>
            </div>
          )}
        </LearningMap>
      )}

      {tab === 'skills' && (
        <div className="skill-list">
          {path.skills.map((sk, i) => (
            <div key={sk.name} className="card">
              <div className="skill">
                <b>{i + 1}. {sk.name}</b>
                <div className="small">{sk.description}</div>
                <div className="reason">💡 為什麼需要：{sk.reason}</div>
              </div>
              <div className="course-links mt">
                {sk.course_ids.map((cid) => {
                  const c = byId.get(cid)
                  if (!c) return null
                  const cls = isCompleted(cid) ? 'done' : plannedIn(cid) >= 0 ? 'planned' : ''
                  return (
                    <button key={cid} className={`course-pill ${cls}`} onClick={() => showCourse(cid)}>
                      {c.name} <span className="tiny muted">{c.code} · {c.credits} 學分</span>
                    </button>
                  )
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'timeline' && (
        <>
          <div className="timeline path-timeline">
            {path.stages.map((st) => (
              <div key={st.label} className="stage">
                <h4>{st.label}</h4>
                {st.course_ids.map((cid) => {
                  const c = byId.get(cid)
                  if (!c) return null
                  const cls = isCompleted(cid) ? 'done' : plannedIn(cid) >= 0 ? 'planned' : ''
                  return (
                    <button key={cid} className={`course-pill ${cls}`} onClick={() => showCourse(cid)}>
                      <span>{c.name}</span><span className="tiny muted">{c.credits} 學分</span>
                    </button>
                  )
                })}
                <div className="tiny muted">
                  {st.course_ids.reduce((s, cid) => s + (byId.get(cid)?.credits ?? 0), 0)} 學分 · 負擔 {st.course_ids.reduce((s, cid) => s + (byId.get(cid)?.workload ?? 0), 0)}
                </div>
              </div>
            ))}
          </div>
          <p className="small muted mt">順序為團隊依先修關係與開課學期整理的建議，實際可依個人進度調整。按「自動排課」可從你目前的進度產生個人化版本。</p>
        </>
      )}
    </>
  )
}

function CoursePanel({ course, byId }: { course: Course; byId: Map<string, Course> }) {
  return (
    <div className="card">
      <div className="row between">
        <h3 style={{ margin: 0 }}>{course.name}</h3>
        <span className={`tag level-${course.level}`}>{course.level}</span>
      </div>
      <div className="small muted">{course.name_en}</div>
      <dl className="kv mt">
        <dt>課號</dt><dd>{course.code}</dd>
        <dt>學分</dt><dd>{course.credits}</dd>
        <dt>開課</dt><dd>{course.terms.join('、')}學期 · 建議大{YEAR_CN[course.suggested_year]}</dd>
        <dt>時間</dt><dd>{course.slot_text}</dd>
        <dt>教師</dt><dd>{course.instructor || '—'}</dd>
        <dt>負擔</dt><dd><Workload value={course.workload} /></dd>
        <dt>評價</dt><dd><Stars value={course.avg_rating} /> {course.review_count ? <span className="tiny muted">({course.review_count} 則)</span> : null}</dd>
        <dt>先修</dt>
        <dd>
          {course.prerequisites.length === 0 && '無'}
          {course.prerequisites.map((p) => (
            <div key={p.course_id}>
              <span className={`tag ${p.type === 'hard' ? 'danger' : 'warn'}`}>{p.type === 'hard' ? '必要' : '建議'}</span>{' '}
              {byId.get(p.course_id)?.name ?? p.course_id} <StatusTag courseId={p.course_id} />
            </div>
          ))}
        </dd>
      </dl>
      <p className="small mt">{course.description}</p>
      {course.workload_note && <p className="small muted">📝 {course.workload_note}</p>}
      <div className="row between mt">
        <AddToPlan course={course} compact />
        <Link to={`/courses/${course.id}`} className="btn sm ghost">完整資訊 →</Link>
      </div>
      <div className="tiny muted mt">資料來源：{course.source} · 更新 {course.updated_at}</div>
    </div>
  )
}
