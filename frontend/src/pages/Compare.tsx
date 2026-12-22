import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { api, type CommonCourse, type CommonGround, type Compare as CompareT, type CompareCourse, type PathSummary } from '../api'
import { ErrorBox, Loading, StatusTag, Workload, YEAR_CN } from '../components/shared'
import './Compare.css'

const MAX_PATHS = 5

/** 讀網址參數：新版 ?ids=a,b,c；相容舊版 ?a=&b=。 */
function readIds(params: URLSearchParams): string[] {
  const ids = params.get('ids')
  const values = ids ? ids.split(',') : [params.get('a'), params.get('b')]
  return [...new Set(values.map((id) => id?.trim()).filter((id): id is string => !!id))]
}

export default function Compare() {
  const [params, setParams] = useSearchParams()
  const [paths, setPaths] = useState<PathSummary[] | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    api.paths().then(setPaths).catch((e) => setError(e.message))
  }, [])

  const { ids, skipped, truncated } = useMemo(() => {
    const requested = readIds(params)
    const valid = requested.filter((id) => paths?.some((p) => p.id === id))
    return { ids: valid.slice(0, MAX_PATHS), skipped: requested.length > valid.length, truncated: valid.length > MAX_PATHS }
  }, [params, paths])
  const update = (next: string[]) => setParams(next.length ? { ids: next.join(',') } : {})

  return (
    <>
      <h1>比較職涯路徑・找出共同點</h1>
      <p className="muted">選擇 2 至 {MAX_PATHS} 條職涯路徑，比較共同課程、共通能力和各自需要的專業課程。</p>
      {error ? <ErrorBox error={error} /> : !paths ? <Loading /> : (
        <>
          <PathPicker paths={paths} ids={ids} onChange={update} />
          {skipped && <p className="alert warning">已略過連結中找不到的職涯路徑。</p>}
          {truncated && <p className="alert warning">此連結超過比較上限，僅顯示前 {MAX_PATHS} 條有效路徑。</p>}
          {ids.length >= 2 && <ComparisonResults key={ids.join(',')} ids={ids} />}
        </>
      )}
    </>
  )
}

function PathPicker({ paths, ids, onChange }: {
  paths: PathSummary[]
  ids: string[]
  onChange: (ids: string[]) => void
}) {
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const full = ids.length >= MAX_PATHS
  const expanded = open && !full
  const normalize = (value: string) => value.toLowerCase().replace(/\s+/g, '')
  const term = normalize(query)
  const options = paths.filter((p) => !ids.includes(p.id) &&
    [p.title, p.category, ...p.keywords].some((text) => normalize(text).includes(term)))

  useEffect(() => {
    if (expanded) list.current?.children[active]?.scrollIntoView({ block: 'nearest' })
  }, [active, expanded, query])

  function choose(path: PathSummary) {
    if (full || ids.includes(path.id)) return
    onChange([...ids, path.id])
    setQuery('')
    setOpen(false)
    setActive(0)
  }

  function handleKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.nativeEvent.isComposing) return
    if (e.key === 'Escape') {
      setOpen(false)
    } else if (e.key === 'Enter' && expanded && options[active]) {
      e.preventDefault()
      choose(options[active])
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const step = e.key === 'ArrowDown' ? 1 : -1
      const start = step === 1 ? 0 : Math.max(0, options.length - 1)
      setOpen(true)
      setActive(expanded && options.length ? (active + step + options.length) % options.length : start)
    }
  }

  return (
    <div className="card mb path-picker">
      <div className="row between">
        <label htmlFor="path-search">選擇職涯路徑</label>
        <div className="row">
          <span className="tag primary" role="status">已選 {ids.length} / {MAX_PATHS} 條</span>
          {ids.length > 0 && <button className="btn sm ghost" onClick={() => { setQuery(''); onChange([]) }}>全部清除</button>}
        </div>
      </div>
      <div className="path-search">
        <input ref={input} id="path-search" role="combobox" autoComplete="off" aria-autocomplete="list"
          aria-expanded={expanded} aria-controls="path-options"
          aria-activedescendant={expanded && options[active] ? `path-option-${active}` : undefined}
          disabled={full} value={full ? '' : query} placeholder={full ? '已達上限，移除一條路徑即可更換' : '搜尋路徑、領域或關鍵字'}
          onFocus={() => { setOpen(true); setActive(0) }}
          onClick={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={handleKey}
          onChange={(e) => { setQuery(e.target.value); setActive(0); setOpen(true) }} />
        <button type="button" className="path-dropdown" tabIndex={-1} disabled={full}
          aria-label={expanded ? '收合路徑清單' : '展開路徑清單'}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => { input.current?.focus(); setOpen(!expanded) }}>
          <svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true">
            <path d="m5 8 5 5 5-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
        </button>
        <div className="path-menu" hidden={!expanded} onMouseDown={(e) => e.preventDefault()}>
          <div id="path-options" ref={list} role="listbox" aria-label="可加入的職涯路徑">
            {options.map((p, i) => (
              <div key={p.id} id={`path-option-${i}`} role="option" aria-selected={i === active}
                onMouseMove={() => setActive(i)} onClick={() => choose(p)}>
                <span>{p.title}</span>
                <span className="small muted">{p.category}</span>
              </div>
            ))}
          </div>
          {!options.length && <div className="small muted" role="status">找不到可加入的路徑，請試試其他關鍵字。</div>}
        </div>
      </div>
      {ids.length > 0 && (
        <div className="row selected-paths">
          {ids.map((id) => {
            const name = paths.find((p) => p.id === id)?.title
            return (
              <button key={id} className="course-pill planned" aria-label={`移除${name}`}
                onClick={() => onChange(ids.filter((x) => x !== id))}>
                {name} <span aria-hidden="true">×</span>
              </button>
            )
          })}
        </div>
      )}
      {ids.length === 1 && <div className="small muted">再選一條路徑即可開始比較。</div>}
    </div>
  )
}

function ComparisonResults({ ids }: { ids: string[] }) {
  const [common, setCommon] = useState<CommonGround | null>(null)
  const [pair, setPair] = useState<CompareT | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let alive = true
    api.commonGround(ids)
      .then((d) => { if (alive) setCommon(d) })
      .catch((e) => { if (alive) setError(e.message) })
    if (ids.length === 2) {
      api.compare(ids[0], ids[1])
        .then((d) => { if (alive) setPair(d) })
        .catch((e) => { if (alive) setError(e.message) })
    }
    return () => { alive = false }
  }, [ids])

  const title = (id: string) => common?.paths.find((p) => p.id === id)?.title ?? id
  const short = (id: string) => title(id).replace(/工程師$/, '')

  return (
    <>
      {error && <ErrorBox error={error} />}
      {!common && !error && <Loading />}

      {common && (
        <>
          <div className="card mb">
            <h3>
              <span className="tag accent">{common.core.length} 門 · {common.core_credits} 學分</span>{' '}
              {ids.length === 2 ? '兩條路徑共同的課' : `這 ${ids.length} 種工作都需要的課`}
            </h3>
            {common.core.length === 0 && <div className="muted small">沒有每條都包含的課，可以看下方「多數路徑共用」。</div>}
            <div className="grid cols-2">
              {common.core.map((c) => <CourseRow key={c.id} c={c} />)}
            </div>
          </div>

          <div className="grid cols-2 mb">
            <div className="card">
              <h3>兩兩重疊度</h3>
              <table className="table">
                <thead><tr><th>路徑</th><th>共同課程</th><th>重疊率</th></tr></thead>
                <tbody>
                  {[...common.overlap].sort((a, b) => b.jaccard - a.jaccard).map((o) => (
                    <tr key={`${o.a}-${o.b}`}>
                      <td className="small">{short(o.a)} ↔ {short(o.b)}</td>
                      <td className="small">{o.common} 門 · {o.common_credits} 學分</td>
                      <td>
                        <div className="grading-bar" style={{ background: 'var(--surface-2)' }}>
                          <i style={{ width: `${Math.round(o.jaccard * 100)}%`, background: 'var(--accent)' }} />
                        </div>
                        <span className="tiny muted">{Math.round(o.jaccard * 100)}%</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="card">
              <h3>共通能力</h3>
              <div className="tiny muted mb">不同路徑裡名稱不同、但用到相同課程的能力。</div>
              {common.shared_skills.length === 0 && <div className="muted small">沒有重疊的能力項目。</div>}
              {common.shared_skills.slice(0, 8).map((s, i) => (
                <div key={i} style={{ padding: '.35rem 0', borderTop: '1px solid var(--border)' }}>
                  <div className="small">
                    <b>{s.a.skill}</b> <span className="tiny muted">（{short(s.a.path_id)}）</span> ↔{' '}
                    <b>{s.b.skill}</b> <span className="tiny muted">（{short(s.b.path_id)}）</span>
                  </div>
                  <div className="tiny muted">共用：{s.courses.map((c) => c.name).join('、')}</div>
                </div>
              ))}
            </div>
          </div>

          {ids.length > 2 && (
            <div className="card mb">
              <h3>多數路徑共用的課（{common.shared.length} 門）</h3>
              <div className="table-wrap">
                <table className="table matrix">
                  <thead>
                    <tr>
                      <th>課程</th>
                      {common.paths.map((p) => <th key={p.id} className="path-col"><Link to={`/paths/${p.id}`}>{short(p.id)}</Link></th>)}
                      <th>出現</th>
                    </tr>
                  </thead>
                  <tbody>
                    {common.shared.map((c) => (
                      <tr key={c.id}>
                        <td>
                          <Link to={`/courses/${c.id}`}>{c.name}</Link>
                          <div className="tiny muted">{c.code} · {c.credits} 學分 · 建議大{YEAR_CN[c.suggested_year]}</div>
                        </td>
                        {common.paths.map((p) => (
                          c.path_ids.includes(p.id) ? <td key={p.id} className="hit">●</td> : <td key={p.id} className="miss">·</td>
                        ))}
                        <td className="small">{c.path_count}/{common.paths.length}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {pair ? (
            <div className="compare-grid comparison-columns">
              <Column title={`僅 ${pair.a.title}`} items={pair.only_a} tone="warn" />
              <Column title="兩條路徑共同" items={pair.common} tone="accent" />
              <Column title={`僅 ${pair.b.title}`} items={pair.only_b} tone="warn" />
            </div>
          ) : ids.length > 2 && (
            <div className="grid cols-2 comparison-columns">
              {common.paths.map((p) => (
                <div key={p.id} className="card">
                  <h3><Link to={`/paths/${p.id}`}>{p.title}</Link> 獨有的課</h3>
                  <div className="small muted mb">共 {p.course_count} 門 · {p.total_credits} 學分；其中 {p.unique.length} 門只出現在這條路徑</div>
                  <div>
                    {p.unique.length === 0 && <div className="muted small">無</div>}
                    {p.unique.map((c) => <CourseRow key={c.id} c={c} />)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </>
  )
}

function CourseRow({ c }: { c: CompareCourse | CommonCourse }) {
  return (
    <div className="row between" style={{ padding: '.35rem 0', borderTop: '1px solid var(--border)' }}>
      <div>
        <Link to={`/courses/${c.id}`}>{c.name}</Link>
        <div className="tiny muted">{c.code} · {c.credits} 學分 · {c.level}</div>
      </div>
      <div className="row" style={{ gap: '.4rem' }}>
        <StatusTag courseId={c.id} />
        <Workload value={c.workload} showLabel={false} />
      </div>
    </div>
  )
}

function Column({ title, items, tone }: { title: string; items: CompareCourse[]; tone: string }) {
  return (
    <div className="card">
      <h3><span className={`tag ${tone}`}>{items.length} 門</span> {title}</h3>
      <div className="small muted mb">{items.reduce((s, c) => s + c.credits, 0)} 學分</div>
      <div>
        {items.length === 0 && <div className="muted small">無</div>}
        {items.map((c) => <CourseRow key={c.id} c={c} />)}
      </div>
    </div>
  )
}
