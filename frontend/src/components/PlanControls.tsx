import { useRef, useState } from 'react'
import { api, ApiError, type Plan } from '../api'
import { defaults, initialTerms, planPayload, restorePlan } from '../planning'
import { useStore } from '../store'
import { ErrorBox, Loading } from './shared'

export default function PlanControls() {
  const { state, set, replace, loggedIn, notify } = useStore()
  const manager = useRef<HTMLDialogElement>(null)
  const [plans, setPlans] = useState<Plan[] | null>(null)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  async function savePlan() {
    if (!loggedIn) return notify('請先登入，才能儲存到伺服器')
    if (!state.planName.trim()) return notify('請輸入計畫名稱')
    setSaving(true)
    const body = planPayload(state)
    try {
      let saved: Plan
      try {
        saved = state.planId ? await api.updatePlan(state.planId, body) : await api.createPlan(body)
      } catch (err) {
        // 只有原計畫確實不存在時才另存，網路中斷時避免重複建立。
        if (!state.planId || !(err instanceof ApiError) || err.status !== 404) throw err
        saved = await api.createPlan(body)
      }
      set({ planId: saved.id })
      notify(`「${saved.name}」的已修、想修與課表已儲存`)
    } catch (err) {
      notify(`儲存失敗：${(err as Error).message}`)
    } finally {
      setSaving(false)
    }
  }

  async function manage() {
    setPlans(null)
    setError('')
    manager.current?.showModal()
    if (!loggedIn) return
    try {
      setPlans(await api.plans())
    } catch (err) {
      setError((err as Error).message)
    }
  }

  function loadPlan(plan: Plan) {
    replace(restorePlan(plan))
    manager.current?.close()
    notify(`已載入「${plan.name}」`)
  }

  async function deletePlan(plan: Plan) {
    if (!window.confirm(`確定刪除伺服器上的「${plan.name}」？`)) return
    try {
      await api.deletePlan(plan.id)
      if (state.planId === plan.id) set({ planId: null })
      setPlans((items) => items?.filter((p) => p.id !== plan.id) ?? [])
    } catch (err) {
      setError(`刪除失敗：${(err as Error).message}`)
    }
  }

  function newPlan() {
    set({
      planId: null, planName: '新的學習計畫', pathId: null, wanted: [],
      semesters: initialTerms(defaults(state)), unscheduled: undefined,
    })
    manager.current?.close()
    notify('已建立新計畫，保留已修課程和學習設定')
  }

  return (
    <>
      <div className="plan-actions">
        <input aria-label="計畫名稱" placeholder="計畫名稱" maxLength={128} value={state.planName}
          onChange={(e) => set({ planName: e.target.value })} />
        <button className="btn" disabled={saving} onClick={manage}>管理計畫</button>
        {!loggedIn && <span className="summary-label">登入後可儲存整份計畫</span>}
        <button className="btn primary" disabled={saving} onClick={savePlan}>
          {saving ? '儲存中…' : state.planId ? '更新到伺服器' : '儲存到伺服器'}
        </button>
      </div>
      <dialog className="pf-editor plan-manager" ref={manager} aria-labelledby="plan-manager-title"
        onClick={(e) => { if (e.target === e.currentTarget) e.currentTarget.close() }}>
        <div className="row between mb">
          <h2 id="plan-manager-title">管理計畫</h2>
          <button className="btn sm" onClick={() => manager.current?.close()}>關閉</button>
        </div>
        <p className="small muted">載入或建立計畫會取代目前的規劃。請先儲存想保留的變更。</p>
        <div className="row between mb">
          <span className="small">新計畫會保留已修課程與學習設定。</span>
          <button className="btn primary sm" onClick={newPlan}>＋ 新計畫</button>
        </div>
        <h3>伺服器上的計畫</h3>
        {error && <ErrorBox error={error} />}
        {!loggedIn ? <p className="muted">登入後可載入或刪除計畫。</p> : (
          <>
            {!plans && !error && <Loading />}
            {plans?.length === 0 && <p className="muted">尚未儲存任何計畫。</p>}
            {plans?.map((p) => (
              <div key={p.id} className="row between plan-line">
                <div>
                  <b>{p.name}</b> {state.planId === p.id && <span className="tag primary">目前</span>}
                  <div className="small muted">已修 {p.completed_course_ids.length} 門 · 想修 {p.settings.wanted_course_ids?.length ?? 0} 門 · {p.semesters.length} 學期</div>
                  <div className="tiny muted">更新 {p.updated_at.replace('T', ' ')}</div>
                </div>
                <div className="row">
                  <button className="btn sm" onClick={() => loadPlan(p)}>載入</button>
                  <button className="btn sm danger" onClick={() => deletePlan(p)}>刪除</button>
                </div>
              </div>
            ))}
          </>
        )}
      </dialog>
    </>
  )
}
