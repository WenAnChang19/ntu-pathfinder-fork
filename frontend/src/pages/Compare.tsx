import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { api, type CommonCourse, type CommonGround, type Compare as CompareT, type CompareCourse, type PathSummary } from '../api'
import { ErrorBox, Loading, StatusTag, Workload, YEAR_CN } from '../components/shared'

/** 讀網址參數：新版 ?ids=a,b,c；相容舊版 ?a=&b=。 */
function readIds(params: URLSearchParams): string[] {
  const ids = params.get('ids')
  if (ids) return [...new Set(ids.split(',').filter(Boolean))]
  return [params.get('a'), params.get('b')].filter((x): x is string => !!x)
}

export default function Compare() {
  const [params, setParams] = useSearchParams()
  const ids = useMemo(() => readIds(params), [params])
  const key = ids.join(',')
  const [paths, setPaths] = useState<PathSummary[]>([])
  const [common, setCommon] = useState<CommonGround | null>(null)
  const [pair, setPair] = useState<CompareT | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    api.paths().then(setPaths).catch((e) => setError(e.message))
  }, [])

  useEffect(() => {
    let alive = true
    setCommon(null)
    setPair(null)
    setError('')
    const sel = key ? key.split(',') : []
    if (sel.length < 2) return
    api.commonGround(sel)
      .then((d) => { if (alive) setCommon(d) })
      .catch((e) => { if (alive) setError(e.message) })
    if (sel.length === 2) {
      api.compare(sel[0], sel[1])
        .then((d) => { if (alive) setPair(d) })
        .catch((e) => { if (alive) setError(e.message) })
    }
    return () => { alive = false }
  }, [key])

  const toggle = (id: string) => {
    const next = ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]
    setParams(next.length ? { ids: next.join(',') } : {})
  }
  const title = (id: string) => common?.paths.find((p) => p.id === id)?.title ?? paths.find((p) => p.id === id)?.title ?? id
  const short = (id: string) => title(id).replace(/工程師$/, '')

  return (
    <>
      <h1>比較職涯路徑・找出共同點</h1>
      <p className="muted">
        選兩條以上的路徑，看看不同工作共同需要哪些課與能力。先修共同基礎，之後想轉方向也不浪費學分。
      </p>
      <div className="card mb">
        <div className="row" style={{ gap: '.4rem', flexWrap: 'wrap' }}>
          {paths.map((p) => (
            <button key={p.id} type="button" className={`toggle-chip${ids.includes(p.id) ? ' on' : ''}`} onClick={() => toggle(p.id)}>
              {ids.includes(p.id) ? '✓ ' : ''}{p.title}
            </button>
          ))}
        </div>
        <div className="row mt" style={{ gap: '.4rem' }}>
          <button className="btn sm" onClick={() => setParams({ ids: paths.map((p) => p.id).join(',') })}>全選（所有工作的共同點）</button>
          {ids.length > 0 && <button className="btn sm ghost" onClick={() => setParams({})}>清除</button>}
          <span className="tiny muted">已選 {ids.length} 條</span>
        </div>
      </div>

      {error && <ErrorBox error={error} />}
      {ids.length < 2 && !error && <div className="alert info">請至少選擇兩條路徑。</div>}
      {ids.length >= 2 && !common && !error && <Loading />}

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
            <div className="compare-grid">
              <Column title={`僅 ${pair.a.title}`} items={pair.only_a} tone="warn" />
              <Column title="兩條路徑共同" items={pair.common} tone="accent" />
              <Column title={`僅 ${pair.b.title}`} items={pair.only_b} tone="warn" />
            </div>
          ) : ids.length > 2 && (
            <div className="grid cols-2">
              {common.paths.map((p) => (
                <div key={p.id} className="card">
                  <h3><Link to={`/paths/${p.id}`}>{p.title}</Link> 獨有的課</h3>
                  <div className="small muted mb">共 {p.course_count} 門 · {p.total_credits} 學分；其中 {p.unique.length} 門只出現在這條路徑</div>
                  {p.unique.length === 0 && <div className="muted small">無</div>}
                  {p.unique.map((c) => <CourseRow key={c.id} c={c} />)}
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
      {items.length === 0 && <div className="muted small">無</div>}
      {items.map((c) => <CourseRow key={c.id} c={c} />)}
    </div>
  )
}
