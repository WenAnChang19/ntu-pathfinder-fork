import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, type Course, type PathDetail, type PathSummary } from '../api'
import { ImportPath } from '../components/Planning'
import { useStore } from '../store'

function PathImport({ paths }: { paths: PathSummary[] }) {
  const [id, setId] = useState('')
  const [path, setPath] = useState<PathDetail>()
  const [error, setError] = useState('')

  useEffect(() => {
    if (!id) return
    let active = true
    api.path(id)
      .then((p) => { if (active) setPath(p) })
      .catch((err) => { if (active) setError(err.message) })
    return () => { active = false }
  }, [id])

  return (
    <section className="card row between mb plan-import">
      <div>
        <h3>從路徑匯入</h3>
        <div className="small muted">一次加入整條路徑，略過已修和重複的課程。原有課表會保留。</div>
      </div>
      <div className="row">
        <select aria-label="選擇要匯入的路徑" value={id}
          onChange={(e) => { setError(''); setPath(undefined); setId(e.target.value) }}>
          <option value="">選擇職涯路徑</option>
          {paths.map((p) => <option key={p.id} value={p.id}>{p.title} · {p.course_count} 門</option>)}
        </select>
        {path && path.id === id ? <ImportPath path={path} /> : (
          <button className="btn primary" disabled>{id && !error ? '載入中…' : '匯入課程'}</button>
        )}
      </div>
      {error && <div role="alert" className="alert error">無法載入路徑，請重新選擇。{error}</div>}
    </section>
  )
}

export default function PlannerCourses({ wanted, courses, paths, byId }: {
  wanted: boolean
  courses: Course[]
  paths: PathSummary[]
  byId: Map<string, Course>
}) {
  const { state, toggleCompleted, toggleWanted, plannedIn, addToSemester, removeFromSemester } = useStore()
  const [query, setQuery] = useState('')
  const [department, setDepartment] = useState('')
  const ids = wanted ? state.wanted : state.completed
  const toggle = wanted ? toggleWanted : toggleCompleted
  const label = wanted ? '想修的課' : '已修的課'
  const credits = ids.reduce((sum, id) => sum + (byId.get(id)?.credits ?? 0), 0)
  const term = query.trim().toLowerCase()
  const departments = [...new Set(courses.map((c) => c.department))]
  const matches = courses.filter((c) =>
    (!department || c.department === department) &&
    [c.name, c.code, c.name_en].some((value) => value?.toLowerCase().includes(term)),
  )

  return (
    <>
      {wanted && <PathImport paths={paths} />}
      <div className="plan-collections">
        <section className="card plan-search">
          <h3>{wanted ? '挑選想修的課' : '登記已修課程'}</h3>
          <p className="small muted">{wanted ? '勾選加入清單，之後再安排學期。' : '勾選已修課程後，會從想修清單和課表移除。'}</p>
          <input type="search" aria-label={`搜尋${label}`} placeholder="搜尋課名、課號" value={query} onChange={(e) => setQuery(e.target.value)} />
          <select aria-label="篩選系所" value={department} onChange={(e) => setDepartment(e.target.value)}>
            <option value="">所有系所</option>
            {departments.map((d) => <option key={d}>{d}</option>)}
          </select>
          <div className="scroll-list">
            {!matches.length && <div className="empty small">找不到符合的課程。</div>}
            {matches.map((c) => {
              const done = wanted && state.completed.includes(c.id)
              return (
                <label className="check" key={c.id}>
                  <input type="checkbox" disabled={done} checked={ids.includes(c.id)} onChange={() => toggle(c.id)} />
                  <span>{c.name}<small className="muted">{c.code} · {c.credits} 學分</small></span>
                  {done && <span className="tag accent">已修</span>}
                </label>
              )
            })}
          </div>
        </section>
        <section className="card plan-list">
          <div className="row between mb">
            <h2>{label}</h2>
            <span className="tag primary" role="status">{ids.length} 門 · {credits} 學分</span>
          </div>
          {wanted && ids.length > 0 && (
            <div className="row between small muted mb">
              <span>從清單移除不會刪除已排入的課程。</span>
              <Link to="/planner/schedule">查看課表 →</Link>
            </div>
          )}
          {!ids.length && <div className="empty">
            {wanted ? '從職涯路徑匯入，或搜尋並勾選想修的課。' : '尚未登記已修課程。請搜尋並勾選修過的課。'}
          </div>}
          {ids.map((id) => {
            const course = byId.get(id)
            const index = plannedIn(id)
            return (
              <div key={id} className="row between plan-line">
                <div>
                  {course ? <Link to={`/courses/${id}`}>{course.name}</Link> : id}
                  {course && <div className="tiny muted">{course.code} · {course.department} · {course.credits} 學分 · {course.terms.join('/')}學期</div>}
                </div>
                <div className="row">
                  {wanted && (state.semesters.length ? (
                    <select className="small" aria-label={`安排${course?.name ?? id}的學期`} value={index}
                      onChange={(e) => {
                        const target = Number(e.target.value)
                        if (target < 0) removeFromSemester(index, id)
                        else addToSemester(target, id)
                      }}>
                      <option value={-1}>未排入課表</option>
                      {state.semesters.map((s, i) => <option key={i} value={i}>{s.label}</option>)}
                    </select>
                  ) : <Link to="/planner/schedule" className="small">新增學期</Link>)}
                  <button className="btn sm ghost" aria-label={`從${label}移除${course?.name ?? id}`} onClick={() => toggle(id)}>移除</button>
                </div>
              </div>
            )
          })}
        </section>
      </div>
    </>
  )
}
