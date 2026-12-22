import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { api, type PathSummary } from '../api'
import { ErrorBox, Loading } from '../components/shared'
import { useStore } from '../store'
import './Home.css'

const EXAMPLES = ['AI 工程師', '類比 IC', '量化研究員']
const GROUPS: Record<string, string> = {
  'AI 與機器人': 'AI 與機器人',
  '軟體': '軟體與資安',
  '軟體與資安': '軟體與資安',
  '軟體與系統': '軟體與資安',
  '軟體與設計': '軟體與資安',
  'IC 設計': 'IC 與半導體',
  '半導體': 'IC 與半導體',
  '硬體系統': '硬體與通訊',
  '通訊與光電': '硬體與通訊',
  '資料與商業': '資料與商業',
  '金融與資料': '資料與商業',
}

function groupOf(path: PathSummary) {
  // The original AI engineer path predates the dedicated AI category.
  if (path.id === 'ai-engineer') return 'AI 與機器人'
  return GROUPS[path.category] || path.category || '其他'
}

function RouteArt() {
  return (
    <svg className="route-art" viewBox="0 0 360 190" fill="none" aria-hidden="true">
      <g stroke="white" strokeWidth="2" opacity=".48" strokeDasharray="5 6">
        <path d="M20 160 H64 Q80 160 80 144 V64 Q80 48 96 48 H146 Q162 48 162 64 V109 H219" />
        <path d="M121 113 V150 Q121 168 139 168 H257 Q275 168 275 150 V55" />
      </g>
      <path d="M20 160 H64 Q80 160 80 144 V129 Q80 113 96 113 H199 Q218 113 218 94 V71 Q218 55 234 55 H315"
        stroke="#a0f4dd" strokeWidth="4" />
      {[[20, 160], [121, 113], [218, 94], [80, 64], [162, 64], [218, 168]].map(([x, y]) => (
        <circle key={x + '-' + y} cx={x} cy={y} r="7" fill="#226b89" stroke="white" strokeWidth="3" />
      ))}
      <circle cx="315" cy="55" r="34" fill="#adffe3" opacity=".23" />
      <circle cx="315" cy="55" r="23" fill="#c5ffec" />
      <path d="m304 55 7 7 14-15" stroke="#10675f" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export default function Home() {
  const { state, loggedIn } = useStore()
  const [params, setParams] = useSearchParams()
  const q = params.get('q') ?? ''
  const group = params.get('group') ?? ''
  const [draft, setDraft] = useState({ q, value: q })
  const [result, setResult] = useState<{ query: string; paths?: PathSummary[]; error?: string }>()
  const paths = result?.query === q ? result.paths : undefined
  const error = result?.query === q ? result.error : undefined
  const [favorites, setFavorites] = useState<{ owner: typeof state.owner; ids: Set<string> }>()
  const favIds = loggedIn && favorites && favorites.owner === state.owner ? favorites.ids : new Set<string>()
  const onlyFav = loggedIn && params.has('favorites')
  if (draft.q !== q) setDraft({ q, value: q })

  useEffect(() => {
    let alive = true
    api.paths(q)
      .then((r) => { if (alive) setResult({ query: q, paths: r }) })
      .catch((e) => { if (alive) setResult({ query: q, error: e.message }) })
    return () => { alive = false }
  }, [q])

  useEffect(() => {
    let alive = true
    if (!loggedIn) return
    api.favorites()
      .then((f) => {
        if (alive) setFavorites({ owner: state.owner, ids: new Set(f.filter((x) => x.target_type === 'path').map((x) => x.target_id)) })
      })
      .catch(() => {})
    return () => { alive = false }
  }, [loggedIn, state.owner])

  function search(value: string) {
    const query = value.trim()
    setDraft({ q, value: query })
    setParams(query ? { q: query } : {})
  }

  function filter(key: string, value: string) {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    setParams(next)
  }

  const groups = new Set(paths?.map(groupOf))
  if (group) groups.add(group)
  const shownPaths = paths?.filter(p => (!onlyFav || favIds.has(p.id)) && (!group || groupOf(p) === group))

  return (
    <div className="explore">
      <section className="hero">
        <RouteArt />
        <h1>從職涯目標，找到下一門課</h1>
        <p>探索臺大課程、看懂先修關係，依照已修進度規劃每個學期。</p>
        <form className="search-box" role="search" onSubmit={e => { e.preventDefault(); search(draft.value) }}>
          <input type="search" aria-label="搜尋職業、技能或領域" value={draft.value}
            onChange={e => setDraft({ q, value: e.target.value })} placeholder="輸入職業、技能或領域" />
          <button className="btn primary" type="submit">搜尋路徑</button>
        </form>
        <div className="chips">
          <span className="small">試試看</span>
          {EXAMPLES.map(ex => (
            <button key={ex} type="button" className="chip" onClick={() => search(ex)}>{ex}</button>
          ))}
        </div>
      </section>

      <div className="row between explore-heading">
        <h2>{q ? '「' + q + '」的搜尋結果' : '探索職涯方向'}
          <span className="small muted" role="status">{shownPaths && shownPaths.length + ' 條路徑'}</span>
        </h2>
        <Link to="/compare" className="small">比較職涯的共同課程 →</Link>
      </div>

      <div className="row explore-filters" role="group" aria-label="篩選學習路徑">
        {['', ...groups].map(label => (
          <button key={label} className="toggle-chip" aria-pressed={label === group}
            onClick={() => filter('group', label)}>{label || '全部領域'}</button>
        ))}
        {loggedIn && (
          <button className="toggle-chip" aria-pressed={onlyFav}
            onClick={() => filter('favorites', onlyFav ? '' : '1')}>★ 我的收藏（{favIds.size}）</button>
        )}
        {(q || onlyFav || group) && <button className="btn ghost sm" onClick={() => search('')}>清除條件</button>}
      </div>

      {error && <ErrorBox error={error} />}
      {!error && !shownPaths && <Loading />}
      {shownPaths && shownPaths.length === 0 && (
        <div className="card empty">
          {onlyFav && !favIds.size ? (
            <>你還沒有收藏任何學習路徑，點進路徑並按「☆ 收藏」即可加入。</>
          ) : (
            <>找不到符合條件的路徑。可以清除篩選條件、改用其他關鍵字，或<Link to="/community">分享你的路徑</Link>。</>
          )}
        </div>
      )}
      {shownPaths && shownPaths.length > 0 && (
        <div className="grid cols-3">
          {shownPaths.map(p => (
            <Link key={p.id} to={'/paths/' + p.id} className="card path-card">
              <div className="row between">
                <span className="tag primary">{p.id === 'ai-engineer' ? groupOf(p) : p.category}</span>
                {favIds.has(p.id)
                  ? <span className="tag accent">★ 已收藏</span>
                  : q && p.matched.length > 0 && <span className="tiny muted">符合：{p.matched.join('、')}</span>}
              </div>
              <h3 className="title">{p.title}</h3>
              <p className="muted">{p.summary}</p>
              <div className="stat-row">
                <span><b>{p.skill_count}</b> 項能力</span>
                <span><b>{p.course_count}</b> 門推薦課</span>
                <span>共 <b>{p.total_credits}</b> 學分</span>
              </div>
              <div className="row between">
                <span className="tiny muted" title={p.verified_by}>
                  {p.verified_by && '✓ 已整理 · '}更新 {p.updated_at}
                </span>
                <strong className="small">查看路徑 →</strong>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  )
}
