import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { api, POST_TAGS, type Section, type Thread } from '../api'
import { useStore } from '../store'
import { LikeButton, Loading } from './shared'

const TAG_TONE: Record<string, string> = { 問題: 'warn', 心得: 'accent', 資源: 'primary', 徵組員: 'danger', 討論: '' }

/** 每堂課的討論串：發問、分享心得、徵組員，可針對特定老師（流水號）並能按讚與回覆。 */
export default function CourseDiscussion({ courseId, sections, onCountChange }: {
  courseId: string
  sections: Section[]
  onCountChange?: (n: number) => void
}) {
  const { state, notify } = useStore()
  const [threads, setThreads] = useState<Thread[] | null>(null)
  const [error, setError] = useState('')
  const [sort, setSort] = useState<'latest' | 'popular'>('latest')
  const [tag, setTag] = useState('')
  const [open, setOpen] = useState<number | null>(null)
  const [form, setForm] = useState({ tag: '問題', title: '', body: '', section_serial: '' })
  const [reply, setReply] = useState('')
  const [busy, setBusy] = useState(false)
  const [composing, setComposing] = useState(false)

  const load = useCallback(() => {
    setError('')
    return api.threads(courseId, { sort, tag })
      .then((t) => { setThreads(t); if (!tag) onCountChange?.(t.length) })
      .catch((e) => setError(e.message))
  }, [courseId, sort, tag, onCountChange])

  useEffect(() => { setThreads(null); load() }, [load])

  const author = state.owner || '匿名'
  const named = sections.filter((s) => s.serial)
  const instructorOf = (serial: string | null) => named.find((s) => s.serial === serial)?.instructor

  const create = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    try {
      const t = await api.createThread(courseId, { author, ...form, section_serial: form.section_serial || null })
      setForm({ tag: '問題', title: '', body: '', section_serial: '' })
      setComposing(false)
      setOpen(t.id)
      notify('已發佈討論')
      await load()
    } catch (err) {
      notify(`發佈失敗：${(err as Error).message}`)
    } finally {
      setBusy(false)
    }
  }

  const sendReply = async (e: FormEvent, t: Thread) => {
    e.preventDefault()
    if (!reply.trim()) return
    setBusy(true)
    try {
      const updated = await api.replyThread(t.id, { author, body: reply.trim() })
      setThreads((cur) => cur?.map((x) => (x.id === t.id ? updated : x)) ?? null)
      setReply('')
    } catch (err) {
      notify(`回覆失敗：${(err as Error).message}`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="card">
      <div className="row between">
        <h3>課程討論串{threads ? `（${threads.length}）` : ''}</h3>
        <button className="btn sm primary" onClick={() => setComposing((c) => !c)}>{composing ? '取消' : '＋ 發起討論'}</button>
      </div>

      {composing && (
        <form className="stack mb" onSubmit={create}>
          <div className="row">
            <label className="field">分類
              <select value={form.tag} onChange={(e) => setForm({ ...form, tag: e.target.value })}>
                {POST_TAGS.map((t) => <option key={t}>{t}</option>)}
              </select>
            </label>
            {named.length > 1 && (
              <label className="field">針對哪位老師
                <select value={form.section_serial} onChange={(e) => setForm({ ...form, section_serial: e.target.value })}>
                  <option value="">整門課</option>
                  {named.map((s) => <option key={s.serial} value={s.serial!}>{s.instructor}（{s.serial}）</option>)}
                </select>
              </label>
            )}
          </div>
          <input placeholder="標題，例如：期中考範圍到哪裡？" value={form.title} maxLength={128}
            onChange={(e) => setForm({ ...form, title: e.target.value })} required />
          <textarea placeholder="內容（可留空）" value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} />
          <div className="row between">
            <span className="tiny muted">以「{author}」身分發佈</span>
            <button className="btn primary sm" disabled={busy}>發佈</button>
          </div>
        </form>
      )}

      <div className="row mb" style={{ gap: '.3rem', flexWrap: 'wrap' }}>
        {['', ...POST_TAGS].map((t) => (
          <button key={t || 'all'} type="button" className={`toggle-chip${tag === t ? ' on' : ''}`} onClick={() => setTag(t)}>{t || '全部'}</button>
        ))}
        <span style={{ flex: 1 }} />
        <select value={sort} onChange={(e) => setSort(e.target.value as 'latest' | 'popular')} style={{ padding: '.25rem .4rem', fontSize: '.85rem' }}>
          <option value="latest">最新回覆</option>
          <option value="popular">最多讚</option>
        </select>
      </div>

      {error && <div className="alert error">{error}</div>}
      {!threads && !error && <Loading />}
      {threads?.length === 0 && <div className="muted small">還沒有討論，發問或分享你的修課心得吧。</div>}
      {threads?.map((t) => (
        <div key={t.id} className="thread">
          <div className="row between" style={{ alignItems: 'flex-start' }}>
            <div>
              {t.tag && <span className={`tag ${TAG_TONE[t.tag] ?? ''}`}>{t.tag}</span>}{' '}
              {t.section_serial && <span className="tag">{instructorOf(t.section_serial) ?? t.section_serial}</span>}{' '}
              <button type="button" className="title" onClick={() => { setOpen(open === t.id ? null : t.id); setReply('') }}>{t.title}</button>
              <div className="tiny muted">{t.author} · {t.created_at.replace('T', ' ')} · {t.reply_count} 則回覆</div>
            </div>
            <LikeButton type="post" id={t.id} likes={t.likes} liked={t.liked} />
          </div>
          {open === t.id && (
            <div className="mt">
              {t.body && <p className="small" style={{ whiteSpace: 'pre-wrap' }}>{t.body}</p>}
              {t.replies.map((r) => (
                <div key={r.id} className="reply">
                  <div className="row between">
                    <span className="tiny muted"><b>{r.author}</b> · {r.created_at.replace('T', ' ')}</span>
                    <LikeButton type="post" id={r.id} likes={r.likes} liked={r.liked} size="xs" />
                  </div>
                  <div className="small" style={{ whiteSpace: 'pre-wrap' }}>{r.body}</div>
                </div>
              ))}
              <form className="row mt" onSubmit={(e) => sendReply(e, t)}>
                <input style={{ flex: 1 }} placeholder={`以「${author}」回覆…`} value={reply} onChange={(e) => setReply(e.target.value)} />
                <button className="btn sm primary" disabled={busy || !reply.trim()}>回覆</button>
              </form>
            </div>
          )}
        </div>
      ))}
    </div>
  )
}
