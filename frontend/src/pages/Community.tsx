import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { api, type Course, type Submission } from '../api'
import { ErrorBox, LikeButton, Loading } from '../components/shared'
import { useStore } from '../store'
import './Community.css'

export default function Community() {
  const { state, notify, loggedIn } = useStore()
  const [subs, setSubs] = useState<Submission[] | null>(null)
  const [error, setError] = useState('')
  const [favs, setFavs] = useState<Set<string>>(new Set())
  const [commentText, setCommentText] = useState<Record<number, string>>({})

  const load = () => api.submissions().then(setSubs).catch((e) => setError(e.message))
  useEffect(() => {
    load()
  }, [])
  useEffect(() => {
    if (!loggedIn) return setFavs(new Set())
    api.favorites().then((f) => setFavs(new Set(f.filter((x) => x.target_type === 'submission').map((x) => x.target_id)))).catch(() => {})
  }, [loggedIn, state.owner])

  const fav = async (s: Submission) => {
    if (!loggedIn) return notify('請先在右上角登入')
    try {
      const r = await api.toggleFavorite({ target_type: 'submission', target_id: String(s.id) })
      setFavs((cur) => { const n = new Set(cur); if (r.favorited) n.add(String(s.id)); else n.delete(String(s.id)); return n })
    } catch (err) {
      notify(`收藏失敗：${(err as Error).message}`)
    }
  }

  const comment = async (s: Submission) => {
    const text = (commentText[s.id] ?? '').trim()
    if (!text) return
    try {
      const updated = await api.commentSubmission(s.id, { author: state.owner || '匿名', text })
      setSubs((cur) => cur?.map((x) => (x.id === s.id ? { ...x, comments: updated.comments } : x)) ?? null)
      setCommentText((cur) => ({ ...cur, [s.id]: '' }))
    } catch (err) {
      notify(`留言失敗：${(err as Error).message}`)
    }
  }

  return (
    <div className="community">
      <header className="row between mb">
        <div>
          <h1>學習路徑投稿</h1>
          <p className="muted">分享你的修課順序與心得，瀏覽其他同學推薦的路線並按讚收藏。</p>
        </div>
        <SubmissionDialog />
      </header>
      <section className="grid" aria-label="公開投稿">
        {error && <ErrorBox error={error} />}
        {!subs && !error && <Loading />}
        {subs?.length === 0 && <div className="card empty">還沒有公開的投稿。</div>}
        {subs?.map((s) => (
          <div key={s.id} className="card">
            <div className="row between">
              <div>
                <span className="tag primary">{s.goal || '未分類'}</span>
                <h3 style={{ marginTop: '.3rem' }}>{s.title}</h3>
                <div className="tiny muted">{s.author} · {s.created_at.replace('T', ' ')}</div>
              </div>
              <div className="row" style={{ gap: '.3rem' }}>
                <LikeButton type="submission" id={s.id} likes={s.likes} liked={!!s.liked} />
                <button className="btn sm" onClick={() => fav(s)}>{favs.has(String(s.id)) ? '★ 已收藏' : '☆ 收藏'}</button>
              </div>
            </div>
            <p className="small mt">{s.description}</p>
            <div className="course-links">
              {s.courses?.map((c, i) => (
                <span key={c.id} className="row" style={{ gap: '.2rem' }}>
                  {i > 0 && <span className="muted">→</span>}
                  <Link to={`/courses/${c.id}`} className="course-pill">{c.name}</Link>
                </span>
              ))}
            </div>
            <div className="mt">
              {s.comments.map((c, i) => (
                <div key={i} className="review">
                  <div className="head"><b>{c.author}</b><span>{c.created_at}</span></div>
                  <div>{c.text}</div>
                </div>
              ))}
              <div className="row mt" style={{ gap: '.4rem' }}>
                <input aria-label="留言" placeholder="提出建議或提問…" value={commentText[s.id] ?? ''} onChange={(e) => setCommentText({ ...commentText, [s.id]: e.target.value })} style={{ flex: 1 }} onKeyDown={(e) => e.key === 'Enter' && comment(s)} />
                <button className="btn sm" onClick={() => comment(s)}>送出</button>
              </div>
            </div>
          </div>
        ))}
      </section>
    </div>
  )
}

const emptyForm = { title: '', goal: '', description: '', course_ids: [] as string[] }

function SubmissionDialog() {
  const { state, notify } = useStore()
  const dialog = useRef<HTMLDialogElement>(null)
  const [form, setForm] = useState(emptyForm)
  const [courses, setCourses] = useState<Course[] | null>(null)
  const [filter, setFilter] = useState('')
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)

  function open() {
    setError('')
    dialog.current?.showModal()
    if (!courses) {
      api.courses().then(setCourses).catch(() => setError('課程載入失敗，請關閉視窗後再試一次。'))
    }
  }

  const toggleCourse = (id: string) => {
    setError('')
    setForm((f) => ({ ...f, course_ids: f.course_ids.includes(id) ? f.course_ids.filter((c) => c !== id) : [...f.course_ids, id] }))
  }
  const filteredCourses = courses?.filter((c) => c.name.includes(filter) || c.code.toLowerCase().includes(filter.toLowerCase()))

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (sending || !courses) return
    if (!form.course_ids.length) return setError('請至少選擇一門課程')
    setSending(true)
    setError('')
    try {
      await api.createSubmission({ author: state.owner || '匿名', ...form })
      dialog.current?.close()
      setForm(emptyForm)
      setFilter('')
      notify('投稿已送出，管理員審核後公開')
    } catch (err) {
      const message = `送出失敗：${(err as Error).message}`
      if (dialog.current?.open) setError(message)
      else notify(message)
    } finally {
      setSending(false)
    }
  }

  return (
    <>
      <button type="button" className="btn primary" aria-haspopup="dialog" onClick={open} disabled={sending}>
        <span aria-hidden="true">＋</span> 投稿你的學習路徑
      </button>
      <dialog ref={dialog} className="submission-dialog" aria-labelledby="submission-title"
        onClick={(e) => { if (e.target === e.currentTarget) e.currentTarget.close() }}>
        <form onSubmit={submit}>
          <div className="row between">
            <h2 id="submission-title">投稿你的學習路徑</h2>
            <button className="btn sm" type="button" onClick={() => dialog.current?.close()}>關閉</button>
          </div>
          <fieldset className="stack" disabled={sending}>
            <label className="field">標題（必填）
              <input required maxLength={128} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="例如：從電子學到類比 IC 實驗室的三年路線" />
            </label>
            <label className="field">職涯目標
              <input value={form.goal} onChange={(e) => setForm({ ...form, goal: e.target.value })} placeholder="例如：類比 IC 設計工程師" />
            </label>
            <label className="field">經驗與建議
              <textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="為什麼這樣排？哪些課要先修？負擔如何？" />
            </label>
            <div className="field">
              <div className="row between">
                <label htmlFor="submission-filter">依修課順序勾選，至少一門</label>
                <span className="tag primary" aria-live="polite">已選 {form.course_ids.length} 門</span>
              </div>
              {form.course_ids.length > 0 && (
                <div className="course-links">
                  {form.course_ids.map((id, i) => (
                    <button key={id} type="button" className="course-pill planned" onClick={() => toggleCourse(id)}>
                      {i + 1}. {courses?.find((c) => c.id === id)?.name}
                      <span aria-label="移除">×</span>
                    </button>
                  ))}
                </div>
              )}
              <input id="submission-filter" type="search" aria-label="篩選課程" placeholder="輸入課名或課號篩選" value={filter} onChange={(e) => setFilter(e.target.value)} />
              <div className="scroll-list">
                {!courses && !error && '載入課程中…'}
                {filteredCourses?.length === 0 && '找不到符合的課程'}
                {filteredCourses?.map((c) => (
                  <label key={c.id} className="check">
                    <input type="checkbox" checked={form.course_ids.includes(c.id)} onChange={() => toggleCourse(c.id)} />
                    <span>{c.name} <span className="tiny muted">{c.code}</span></span>
                  </label>
                ))}
              </div>
            </div>
          </fieldset>
          <div className="submission-actions">
            {error && <div className="alert error" role="alert">{error}</div>}
            <div className="row between">
              <span className="small muted">以「{state.owner || '匿名'}」投稿</span>
              <button className="btn primary" type="submit" disabled={sending || !courses}>{sending ? '送出中…' : '送出審核'}</button>
            </div>
          </div>
        </form>
      </dialog>
    </>
  )
}
