import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { api, DAY_NAMES, PERIOD_TIMES, type CheckResult, type Course, type Issue, type PathSummary } from '../api'
import PlanControls from '../components/PlanControls'
import { Setup } from '../components/Planning'
import { ErrorBox, Loading, Workload } from '../components/shared'
import { useStore } from '../store'
import PlannerCourses from './PlannerCourses'
import './Planner.css'

const tabs = [
  { id: 'completed', label: '已修的課' },
  { id: 'wanted', label: '想修的課' },
  { id: 'schedule', label: '課表' },
] as const

export default function Planner() {
  const { state } = useStore()
  const { tab } = useParams()
  const active = tab === 'wanted' || tab === 'schedule' ? tab : 'completed'
  const [courses, setCourses] = useState<Course[] | null>(null)
  const [paths, setPaths] = useState<PathSummary[]>([])
  const [error, setError] = useState('')
  const [pathError, setPathError] = useState('')
  useEffect(() => {
    api.courses().then(setCourses).catch((e) => setError(e.message))
    api.paths().then(setPaths).catch((e) => setPathError(e.message))
  }, [])
  const byId = useMemo(() => new Map(courses?.map((c) => [c.id, c]) ?? []), [courses])
  const counts = { completed: state.completed.length, wanted: state.wanted.length, schedule: state.semesters.length }

  return (
    <div className="planner">
      <div className="row between">
        <h1>我的學習規劃</h1>
        <PlanControls key={state.owner} />
      </div>
      <p className="small muted mt">草稿已自動儲存在此瀏覽器</p>
      <nav aria-label="我的規劃子頁面" className="plan-tabs">
        {tabs.map(({ id, label }) => (
          <Link key={id} to={`/planner/${id}`} aria-current={active === id ? 'page' : undefined}>
            {label} <span>{counts[id]}{id === 'schedule' ? ' 學期' : ' 門'}</span>
          </Link>
        ))}
      </nav>
      {pathError && active !== 'completed' && <ErrorBox error={pathError} />}
      {error ? <ErrorBox error={error} /> : !courses ? <Loading /> : active === 'schedule' ? (
        <Schedule courses={courses} paths={paths} byId={byId} />
      ) : (
        <PlannerCourses key={`${active}-${state.planId ?? 'draft'}`} wanted={active === 'wanted'} courses={courses} paths={paths} byId={byId} />
      )}
    </div>
  )
}

function Schedule({ courses, paths, byId }: { courses: Course[]; paths: PathSummary[]; byId: Map<string, Course> }) {
  const store = useStore()
  const { state, set, notify, addToSemester, removeFromSemester, addSemester, removeSemester, setSemesters } = store
  const [check, setCheck] = useState<CheckResult | null>(null)
  const [error, setError] = useState('')
  const [viewSem, setViewSem] = useState(0)
  const [target, setTarget] = useState<{ id: string; ids: string[] }>()
  useEffect(() => {
    const id = state.pathId
    if (!id) return
    let alive = true
    api.path(id).then((p) => {
      if (alive) setTarget({ id, ids: p.courses.map((c) => c.id) })
    }).catch(() => { if (alive) notify('無法載入目標路徑') })
    return () => { alive = false }
  }, [state.pathId, notify])
  const pathCourseIds = target && target.id === state.pathId ? target.ids : []

  useEffect(() => {
    let alive = true
    const timer = window.setTimeout(() => {
      api.checkPlan({ completed_course_ids: state.completed, semesters: state.semesters, ...state.settings })
        .then((report) => { if (alive) { setCheck(report); setError('') } })
        .catch((e) => { if (alive) { setCheck(null); setError(e.message) } })
    }, 250)
    return () => { alive = false; window.clearTimeout(timer) }
  }, [state.completed, state.semesters, state.settings])

  const issueMap = useMemo(() => {
    const m = new Map<string, Issue['level']>()
    check?.semesters.forEach((s, si) =>
      s.issues.forEach((i) =>
        i.course_ids.forEach((cid) => {
          if (!state.semesters[si]?.course_ids.includes(cid)) return
          const key = `${si}:${cid}`
          const cur = m.get(key)
          if (i.level === 'error' || (i.level === 'warning' && cur !== 'error')) m.set(key, i.level)
        }),
      ),
    )
    return m
  }, [check, state.semesters])
  const totalPlannedCredits = state.semesters.reduce((s, sem) => s + sem.course_ids.reduce((a, c) => a + (byId.get(c)?.credits ?? 0), 0), 0)
  const outstanding = pathCourseIds.filter((id) => !store.isCompleted(id) && store.plannedIn(id) < 0)
  const remaining = state.wanted.filter((id) => store.plannedIn(id) < 0)
  const viewSemester = state.semesters[Math.min(viewSem, state.semesters.length - 1)]

  // 想修清單優先，其次是目標路徑，其餘按系所分組。
  const addGroups = (sem: { course_ids: string[] }) => {
    const candidates = courses.filter((c) => !state.completed.includes(c.id) && !sem.course_ids.includes(c.id))
    const groups: { label: string; items: Course[] }[] = []
    const wanted = candidates.filter((c) => state.wanted.includes(c.id))
    if (wanted.length) groups.push({ label: '想修的課', items: wanted })
    const others = candidates.filter((c) => !state.wanted.includes(c.id))
    const inPath = others.filter((c) => pathCourseIds.includes(c.id))
    if (inPath.length) groups.push({ label: '目標路徑的課程', items: inPath })
    const rest = others.filter((c) => !pathCourseIds.includes(c.id))
    const depts = [...new Set(rest.map((c) => c.department))].sort((x, y) => x.localeCompare(y, 'zh-Hant'))
    depts.forEach((d) => groups.push({ label: d, items: rest.filter((c) => c.department === d) }))
    return groups
  }

  return (
    <>
      {error && <ErrorBox error={error} />}
      <div className="grid cols-4 mb">
        <div className="card compact">
          <div className="summary-label">待排課程</div>
          <Link to="/planner/wanted"><b style={{ fontSize: '1.3rem' }}>{remaining.length}</b> 門 →</Link>
        </div>
        <div className="card compact"><div className="summary-label">規劃中</div><b style={{ fontSize: '1.3rem' }}>{totalPlannedCredits}</b> 學分 · {state.semesters.length} 學期</div>
        <div className="card compact">
          <div className="summary-label">檢查結果</div>
          {check ? (
            <span>
              <span className={`tag ${check.summary.error ? 'danger' : 'accent'}`}>{check.summary.error} 錯誤</span>{' '}
              <span className="tag warn">{check.summary.warning} 警告</span>{' '}
              <span className="tag info">{check.summary.info} 提示</span>
            </span>
          ) : <span className="muted small">檢查中…</span>}
        </div>
        <div className="card compact">
          <div className="summary-label">目標路徑</div>
          <select aria-label="目標路徑" value={state.pathId ?? ''} onChange={(e) => set({ pathId: e.target.value || null, unscheduled: undefined })} style={{ width: '100%', padding: '.3rem' }}>
            <option value="">（未選擇）</option>
            {paths.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
          </select>
        </div>
      </div>

      {outstanding.length > 0 && <section className="pf-note mb">
        <b>目標路徑尚未排入 · {outstanding.length} 門</b>
        <details open={!!state.unscheduled?.length}>
          <summary>查看課程與上次排課原因</summary>
          {outstanding.map(id => <div key={id}><Link to={`/courses/${id}`}>{byId.get(id)?.name ?? id}</Link> · {state.unscheduled?.find(u=>u.course_id===id)?.reason ?? '可手動加入學期或重新排課'}</div>)}
        </details>
      </section>}
      <div className="stack">
        <details className="card compact plan-limits">
          <summary>修課限制 · 每學期 {state.settings.min_credits}–{state.settings.max_credits} 學分，負擔上限 {state.settings.workload_limit}</summary>
          <div className="row">
            <label className="field">學分下限<input type="number" value={state.settings.min_credits} onChange={(e) => set({ settings: { ...state.settings, min_credits: Number(e.target.value) } })} style={{ width: 70 }} /></label>
            <label className="field">學分上限<input type="number" value={state.settings.max_credits} onChange={(e) => set({ settings: { ...state.settings, max_credits: Number(e.target.value) } })} style={{ width: 70 }} /></label>
            <label className="field">負擔上限<input type="number" value={state.settings.workload_limit} onChange={(e) => set({ settings: { ...state.settings, workload_limit: Number(e.target.value) } })} style={{ width: 70 }} /></label>
            <details className="setting-tip"><summary>學分設定說明</summary>臺大一般學期學分下限 12（大四 9）、上限 25。</details>
            <details className="setting-tip"><summary>負擔上限說明</summary>各課預估負擔（1–5）加總。</details>
          </div>
        </details>
        {/* 學期欄位 */}
        <div className="card">
          <div className="row between mb">
            <h3 style={{ margin: 0 }}>學期規劃</h3>
            <div className="row">
              <Setup title="調整學習設定" />
              {state.pathId ? <Setup key={state.pathId} className="btn sm accent" pathId={state.pathId} title="依路徑自動排課" /> : <span className="small muted">請選擇目標路徑</span>}
              <button className="btn sm" onClick={addSemester}>+ 新增學期</button>
            </div>
          </div>
          <div className="grid cols-2">
            {state.semesters.map((sem, si) => {
              const rep = check?.semesters[si]
              return (
                <div key={si} className="semester-col">
                  <h4>
                    <span className="row" style={{ gap: '.3rem' }}>
                      <input aria-label="學期名稱" value={sem.label} onChange={(e) => setSemesters(state.semesters.map((s, i) => (i === si ? { ...s, label: e.target.value } : s)))} style={{ width: 80, padding: '.15rem .4rem', fontSize: '.85rem' }} />
                      <select aria-label="上下學期" value={sem.term} onChange={(e) => setSemesters(state.semesters.map((s, i) => (i === si ? { ...s, term: e.target.value as '上' | '下' } : s)))} style={{ padding: '.15rem .3rem', fontSize: '.85rem' }}>
                        <option value="上">上</option><option value="下">下</option>
                      </select>
                    </span>
                    <span className="tiny muted">
                      {rep ? `${rep.credits} 學分 · 負擔 ${rep.workload}` : ''}
                      <button className="btn sm ghost" onClick={() => setViewSem(si)} title="查看週課表">📅</button>
                      <button className="btn sm ghost" onClick={() => removeSemester(si)} title="刪除學期">✕</button>
                    </span>
                  </h4>
                  {sem.course_ids.map((cid) => {
                    const c = byId.get(cid)
                    const lv = issueMap.get(`${si}:${cid}`)
                    return (
                      <div key={cid} className={`item ${lv === 'error' ? 'bad' : lv === 'warning' ? 'warn' : ''}`}>
                        <span><Link to={`/courses/${cid}`}>{c?.name ?? cid}</Link> <span className="tiny muted">{c?.credits} 學分</span></span>
                        <span className="row" style={{ gap: '.2rem' }}>
                          {c && <Workload value={c.workload} showLabel={false} />}
                          <button onClick={() => removeFromSemester(si, cid)} title="移除">✕</button>
                        </span>
                      </div>
                    )
                  })}
                  <div className="add-row">
                    <select aria-label={`加入課程到 ${sem.label}`} value="" onChange={(e) => { if (e.target.value) addToSemester(si, e.target.value) }}>
                      <option value="">+ 加入課程…</option>
                      {addGroups(sem).map((g) => (
                        <optgroup key={g.label} label={g.label}>
                          {g.items.map((c) => (
                            <option key={c.id} value={c.id}>{c.name}（{c.credits} 學分，{c.terms.join('/')}）</option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                  </div>
                  {rep && rep.issues.length > 0 && (
                    <div className="stack mt" style={{ gap: '.3rem' }}>
                      {rep.issues.map((i, k) => <div key={k} className={`alert ${i.level}`} style={{ padding: '.3rem .5rem', fontSize: '.8rem' }}>{i.message}</div>)}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
          {state.semesters.length === 0 && <div className="empty">尚無學期，按「新增學期」開始規劃。</div>}
        </div>

        {/* 週課表 */}
        {viewSemester && (
          <div className="card">
            <div className="row between mb">
              <h3 style={{ margin: 0 }}>週課表 · {viewSemester.label}</h3>
              <select aria-label="選擇課表學期" value={Math.min(viewSem, state.semesters.length - 1)} onChange={(e) => setViewSem(Number(e.target.value))}>
                {state.semesters.map((s, i) => <option key={i} value={i}>{s.label}</option>)}
              </select>
            </div>
            <div className="timetable-wrap">
              <Timetable courses={viewSemester.course_ids.map((c) => byId.get(c)).filter((c): c is Course => !!c)} />
            </div>
            <div className="summary-label mt">紅色：衝堂；時間另訂課程不顯示</div>
          </div>
        )}
      </div>
    </>
  )
}

function Timetable({ courses }: { courses: Course[] }) {
  const periods = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]
  const days = [1, 2, 3, 4, 5]
  const cell = new Map<string, Course[]>()
  courses.forEach((c) => c.slots.forEach((s) => s.periods.forEach((p) => {
    const key = `${s.day}-${p}`
    cell.set(key, [...(cell.get(key) ?? []), c])
  })))
  return (
    <table className="timetable">
      <thead>
        <tr><th style={{ width: 54 }}>節次</th>{days.map((d) => <th key={d}>週{DAY_NAMES[d]}</th>)}</tr>
      </thead>
      <tbody>
        {periods.map((p) => (
          <tr key={p}>
            <th>{p}<span className="time">{PERIOD_TIMES[p]}</span></th>
            {days.map((d) => {
              const cs = cell.get(`${d}-${p}`) ?? []
              return (
                <td key={d} className={cs.length > 1 ? 'clash' : cs.length ? 'filled' : ''} title={cs.map((c) => c.name).join(' / ')}>
                  {cs.map((c) => c.name).join(' / ')}
                </td>
              )
            })}
          </tr>
        ))}
      </tbody>
    </table>
  )
}
