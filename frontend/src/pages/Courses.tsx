import { useEffect, useState } from 'react'
import { api, type Course, type Meta } from '../api'
import { CourseCard, ErrorBox, Loading } from '../components/shared'
import { useStore } from '../store'

function CourseActions({ course }: { course: Course }) {
  const { state, toggleWanted, toggleCompleted, isCompleted, plannedIn, removeFromSemester, notify } = useStore()
  const wanted = state.wanted.includes(course.id)
  const semester = plannedIn(course.id)

  if (isCompleted(course.id)) {
    return <button className="btn sm ghost" onClick={() => toggleCompleted(course.id)}>取消已修</button>
  }

  return (
    <div className="row" style={{ gap: '.4rem' }}>
      <button className="btn sm" onClick={() => {
        toggleWanted(course.id)
        notify(`「${course.name}」已${wanted ? '移出' : '加入'}想修清單`)
      }}>
        {wanted ? '移出想修清單' : '加入想修的課'}
      </button>
      {semester >= 0 && (
        <button className="btn sm ghost" onClick={() => removeFromSemester(semester, course.id)}>移出課表</button>
      )}
    </div>
  )
}

export default function Courses() {
  const [q, setQ] = useState('')
  const [department, setDepartment] = useState('')
  const [level, setLevel] = useState('')
  const [term, setTerm] = useState('')
  const [meta, setMeta] = useState<Meta | null>(null)
  const [courses, setCourses] = useState<Course[] | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    api.meta().then(setMeta).catch(() => {})
  }, [])

  useEffect(() => {
    let alive = true
    const t = window.setTimeout(() => {
      api.courses({ q, department, level, term })
        .then((r) => { if (alive) { setCourses(r); setError('') } })
        .catch((e) => { if (alive) setError(e.message) })
    }, 200)
    return () => { alive = false; window.clearTimeout(t) }
  }, [q, department, level, term])

  return (
    <>
      <h1>課程查詢</h1>
      <p className="muted">搜尋課程名稱、課號、教師或篩選系所與開課學期。</p>
      <div className="card row mb">
        <input aria-label="搜尋課程" placeholder="搜尋課名、課號、教師或關鍵字" value={q} onChange={(e) => setQ(e.target.value)} style={{ flex: 1, minWidth: 220 }} />
        <select value={department} onChange={(e) => setDepartment(e.target.value)}>
          <option value="">所有系所</option>
          {meta?.departments.map((d) => <option key={d} value={d}>{d}</option>)}
        </select>
        <select value={level} onChange={(e) => setLevel(e.target.value)}>
          <option value="">所有層級</option>
          <option value="基礎">基礎</option>
          <option value="核心">核心</option>
          <option value="進階">進階</option>
        </select>
        <select value={term} onChange={(e) => setTerm(e.target.value)}>
          <option value="">上/下學期</option>
          <option value="上">上學期開課</option>
          <option value="下">下學期開課</option>
        </select>
      </div>
      {error && <ErrorBox error={error} />}
      {!error && !courses && <Loading />}
      {courses && (
        <>
          <div className="small muted mb">共 {courses.length} 門課程</div>
          {courses.length === 0 && <div className="card empty">沒有符合條件的課程。</div>}
          <div className="grid cols-3">
            {courses.map((c) => (
              <CourseCard key={c.id} course={c}>
                <CourseActions course={c} />
              </CourseCard>
            ))}
          </div>
        </>
      )}
    </>
  )
}
