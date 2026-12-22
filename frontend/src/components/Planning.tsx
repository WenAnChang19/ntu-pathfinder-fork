import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api, type CheckResult, type Course, type PathDetail, type SuggestResult } from '../api'
import { defaults, initialTerms, labels, mergeWanted, nextCourses, termAt } from '../planning'
import { useStore } from '../store'
import './planning.css'

function useCatalog() {
  const [catalog, load] = useState<Course[]>([])
  const [error, fail] = useState('')
  useEffect(() => {
    let active = true
    api
      .courses()
      .then((c) => {
        if (active) load(c)
      })
      .catch((e) => {
        if (active) fail(e.message)
      })
    return () => {
      active = false
    }
  }, [])
  return { catalog, error }
}

export function ImportPath({ path, goToList = false }: { path: PathDetail; goToList?: boolean }) {
  const { state, set, notify } = useStore()
  const navigate = useNavigate()
  const wanted = mergeWanted(state.wanted, state.completed, path.courses.map((c) => c.id))
  const count = wanted.length - state.wanted.length
  function add() {
    if (count > 0) {
      set({ wanted, pathId: state.pathId ?? path.id })
      notify(`已從「${path.title}」加入 ${count} 門想修的課`)
    } else {
      notify('這條路徑的課程都已修過或已在想修清單中')
    }
    if (goToList) navigate('/planner/wanted')
  }
  return (
    <button type="button" className="btn primary" disabled={!goToList && count === 0} onClick={add}>
      {goToList ? '匯入想修的課' : count ? `匯入 ${count} 門課` : '無新課程可匯入'}
    </button>
  )
}

export function Setup({
  pathId,
  title = '學習設定',
  className = 'btn sm',
}: {
  pathId?: string
  title?: string
  className?: string
}) {
  const [open, toggle] = useState(false)
  return (
    <>
      <button className={className} onClick={() => toggle(true)}>
        {title}
      </button>
      {open && <Editor pathId={pathId} close={() => toggle(false)} />}
    </>
  )
}

function Editor({ pathId, close }: { pathId?: string; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const { state, set, notify } = useStore()
  const navigate = useNavigate()
  const { catalog, error } = useCatalog()
  const [form, edit] = useState(defaults(state))
  const [done, mark] = useState(state.completed)
  const [search, query] = useState('')
  const [busy, wait] = useState(false)
  const [failure, fail] = useState('')
  const [preview, show] = useState<SuggestResult & { check: CheckResult }>()
  useEffect(() => {
    ref.current?.showModal()
  }, [])
  const name = (id: string) => catalog.find((c) => c.id === id)?.name ?? id
  const occupied = state.semesters.some((s) => s.course_ids.length)
  const departments = [...new Set(catalog.map((c) => c.department))]
  const results = catalog
    .filter((c) =>
      [c.name, c.code, c.department, c.name_en].join(' ').toLowerCase().includes(search.trim().toLowerCase()),
    )
    .sort((a, b) => Number(b.department === form.department) - Number(a.department === form.department))
  async function submit() {
    if (pathId && !preview) {
      wait(true)
      fail('')
      const first = termAt(form.start)
      try {
        const result = await api.suggest({
          path_id: pathId,
          completed_course_ids: done,
          start_label: first.label,
          start_term: first.term,
          num_semesters: form.end - form.start + 1,
          max_credits: form.cap,
          workload_limit: state.settings.workload_limit,
        })
        const check = await api.checkPlan({
          ...state.settings,
          completed_course_ids: done,
          semesters: result.semesters,
        })
        show({ ...result, check })
        ref.current?.scrollTo(0, 0)
      } catch (e) {
        fail((e as Error).message)
      } finally {
        wait(false)
      }
      return
    }
    const kept = state.semesters.map((s) => ({
      ...s,
      course_ids: s.course_ids.filter((id) => !done.includes(id)),
    }))
    set({
      profile: form,
      completed: done,
      semesters: preview?.semesters ?? (occupied ? kept : initialTerms(form)),
      unscheduled: preview?.unscheduled,
      ...(preview && { pathId }),
    })
    close()
    notify(preview ? '已套用學期計畫' : '已更新學習設定')
    if (preview) navigate('/planner/schedule')
  }
  return (
    <dialog className="pf-editor" ref={ref} onCancel={close} aria-labelledby="pf-title">
      <div className="row between mb">
        <h2 id="pf-title">{preview ? '預覽學期計畫' : pathId ? '設定自動排課' : '我的學習設定'}</h2>
        <button className="btn sm" onClick={close}>
          取消
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {preview ? (
        <>
          <p>
            已排入 {preview.semesters.flatMap((s) => s.course_ids).length} 門 · 未排入{' '}
            {preview.unscheduled.length} 門
          </p>
          {preview.unscheduled.map((u) => (
            <p key={u.course_id} className="pf-note">
              {name(u.course_id)}｜{u.reason}
            </p>
          ))}
          {preview.semesters.map((s, i) => (
            <div className="pf-term" key={s.label}>
              <b>
                {s.label} ·{' '}
                {catalog.filter((c) => s.course_ids.includes(c.id)).reduce((n, c) => n + c.credits, 0)} 學分
              </b>
              <div>{s.course_ids.map(name).join('、') || '尚無路徑課程'}</div>
              {preview.check.semesters[i]?.issues
                .filter((issue) => issue.kind !== 'credits')
                .map((issue) => (
                  <div className="small pf-note" key={issue.message}>
                    {issue.message}
                  </div>
                ))}
            </div>
          ))}
          {preview.check.semesters.some((s) => s.issues.some((i) => i.kind === 'credits')) && (
            <p className="small muted">
              部分學期低於設定的 {state.settings.min_credits}{' '}
              學分下限。這份計畫只含路徑課程，請另加系必修或通識課。
            </p>
          )}
          {occupied && (
            <p className="pf-note">套用將取代目前全部學期與排課，包含手動加入的課程。取消可保留原計畫。</p>
          )}
        </>
      ) : (
        <fieldset disabled={busy}>
          <div className="grid cols-2 mb">
            <label className="field">
              年級與起始學期
              <select
                value={form.start}
                onChange={(e) =>
                  edit({ ...form, start: +e.target.value, end: Math.max(form.end, +e.target.value) })
                }
              >
                {labels.map((l, i) => (
                  <option key={l} value={i}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              預計畢業學期
              <select value={form.end} onChange={(e) => edit({ ...form, end: +e.target.value })}>
                {labels.map((l, i) => (
                  <option key={l} disabled={i < form.start} value={i}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              科系（優先列出本系課）
              <input
                list="pf-depts"
                placeholder="輸入或選擇科系"
                value={form.department}
                onChange={(e) => edit({ ...form, department: e.target.value })}
              />
            </label>
            <datalist id="pf-depts">
              {departments.map((d) => (
                <option key={d}>{d}</option>
              ))}
            </datalist>
            <label className="field">
              每學期路徑學分上限
              <input
                type="number"
                min={1}
                max={state.settings.max_credits}
                value={form.cap || ''}
                onChange={(e) => edit({ ...form, cap: +e.target.value })}
              />
            </label>
          </div>
          <b>已修課程 · {done.length} 門</b>
          <div className="row">
            {done.map((id) => (
              <button className="btn sm" key={id} onClick={() => mark(done.filter((x) => x !== id))}>
                {name(id)} ×
              </button>
            ))}
          </div>
          <input
            type="search"
            aria-label="搜尋已修課程"
            placeholder="搜尋課名、課號或系所"
            value={search}
            onChange={(e) => query(e.target.value)}
          />
          <div className="pf-options">
            {results.map((c) => (
              <label key={c.id}>
                <input
                  type="checkbox"
                  checked={done.includes(c.id)}
                  onChange={(e) => mark(e.target.checked ? [...done, c.id] : done.filter((x) => x !== c.id))}
                />{' '}
                {c.name} <small>{c.code}</small>
              </label>
            ))}
            {!results.length && (catalog.length ? '沒有符合的課程' : '讀取中…')}
          </div>
          <p className="small muted">
            設定保存在此瀏覽器。起始學期是下一個要排課的學期。
            {occupied && !pathId && '保留原課表，標為已修的課將移出計畫。'}
          </p>
        </fieldset>
      )}
      {failure && <p role="alert">{failure}</p>}
      {(!Number.isInteger(form.cap) || form.cap < 1 || form.cap > state.settings.max_credits) && (
        <p role="alert">請輸入 1 至 {state.settings.max_credits} 的整數學分。</p>
      )}
      <div className="row">
        {preview && (
          <button className="btn" onClick={() => show(undefined)}>
            返回調整
          </button>
        )}
        <button
          className="btn primary"
          disabled={
            busy ||
            !!preview?.check.summary.error ||
            !catalog.length ||
            !Number.isInteger(form.cap) ||
            form.cap < 1 ||
            form.cap > state.settings.max_credits
          }
          onClick={submit}
        >
          {busy ? '排課中…' : preview ? '套用學期計畫' : pathId ? '預覽排課結果' : '儲存設定'}
        </button>
      </div>
    </dialog>
  )
}

export function Recommendations({ path }: { path: PathDetail }) {
  const { state, set, notify } = useStore()
  const { catalog, error } = useCatalog()
  const { added, existing, index, target } = nextCourses(path.courses, catalog, state)
  const current = existing.filter((c) => path.courses.some((x) => x.id === c.id))
  const add = () => {
    const semesters = state.semesters.map((s, i) =>
      i === index ? { ...s, course_ids: [...s.course_ids, ...added.map((c) => c.id)] } : s,
    )
    set({ semesters, pathId: state.pathId ?? path.id })
    notify(`已加入${target.label}，共 ${added.length} 門`)
  }
  return (
    <section className="card mb pf-next">
      <div className="row between">
        <h3>下一學期推薦 · {target.label}</h3>
        <Setup title={state.profile ? '調整設定' : '設定年級與已修課程'} />
      </div>
      {current.length > 0 && <p>已排入本路徑 · {current.map((c) => c.name).join('、')}</p>}
      {error ||
        (!catalog.length ? (
          '載入中…'
        ) : index < 0 ? (
          <p>目前計畫沒有{target.label}，請調整起始學期或重新排課。</p>
        ) : added.length ? (
          <>
            <p className="small muted">
              依開課學期、已修紀錄與剩餘負擔篩選，優先推薦後續課程需要的基礎課。未列時段請另行核對。
            </p>
            <div className="row">
              {added.map((c) => (
                <Link className="btn" key={c.id} to={`/courses/${c.id}`}>
                  {c.name} · {c.credits} 學分
                </Link>
              ))}
              <button className="btn accent" onClick={add}>
                加入{target.label}（{added.length} 門）
              </button>
            </div>
          </>
        ) : (
          <p className="small muted">目前沒有可再加入的推薦課程。可查看已排課程或調整已修紀錄與學分上限。</p>
        ))}
    </section>
  )
}
