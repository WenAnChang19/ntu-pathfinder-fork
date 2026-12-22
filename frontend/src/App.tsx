import { Setup } from './components/Planning'
import { useEffect, useState, type FormEvent } from 'react'
import { NavLink, Outlet } from 'react-router-dom'
import { api, type Meta } from './api'
import { useStore } from './store'

export default function App() {
  const { toast } = useStore()
  const [meta, setMeta] = useState<Meta | null>(null)

  useEffect(() => {
    api.meta().then(setMeta).catch(() => setMeta(null))
  }, [])

  return (
    <>
      <header className="nav">
        <div className="nav-inner">
          <NavLink to="/" className="brand">
            NTU PathFinder <span>beta</span>
          </NavLink>
          <nav className="nav-links">
            <NavLink to="/" end>學習路徑</NavLink>
            <NavLink to="/compare">職涯比較</NavLink>
            <NavLink to="/courses">課程查詢</NavLink>
            <NavLink to="/planner">我的規劃</NavLink>
            <NavLink to="/community">路徑投稿</NavLink>
          </nav>
          <Setup />
          <AuthBox />
        </div>
      </header>
      <main className="page">
        <Outlet />
      </main>
      <footer className="footer">
        NTU PathFinder — 台大學生個人化學習地圖（第 G 組期末專題）。
        {meta && (
          <>
            {' '}課程資料來源：<a href={meta.data_source_url} target="_blank" rel="noreferrer">{meta.data_source}</a>，更新日期 {meta.data_updated_at}。
            課號與時段為人工整理，選課前請以臺大課程網為準。
          </>
        )}
        {!meta && <> 無法連線到後端 API，請先啟動 backend（port 8000）。</>}
      </footer>
      {toast && <div className="toast">{toast}</div>}
    </>
  )
}

/** 右上角登入區：未登入顯示「登入」按鈕並展開帳密表單；已登入顯示使用者名稱與登出。 */
function AuthBox() {
  const { state, loggedIn, login, logout, notify } = useStore()
  const [open, setOpen] = useState(false)
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setErr('')
    try {
      await login(username.trim(), password, mode)
      setOpen(false)
      setPassword('')
      notify(mode === 'register' ? `已註冊並登入「${username.trim()}」` : `歡迎回來，${username.trim()}`)
    } catch (e2) {
      setErr((e2 as Error).message)
    } finally {
      setBusy(false)
    }
  }

  if (loggedIn && state.owner) {
    return (
      <div className="nav-user">
        <span className="small"><span className="tiny muted">已登入</span> <b>{state.owner}</b></span>
        <button className="btn sm" onClick={() => logout().then(() => notify('已登出'))}>登出</button>
      </div>
    )
  }
  return (
    <div className="nav-user">
      <button className="btn sm primary" onClick={() => setOpen((o) => !o)} aria-expanded={open}>登入 / 註冊</button>
      {open && (
        <form className="auth-pop card" onSubmit={submit}>
          <div className="row" style={{ gap: '.25rem' }}>
            <button type="button" className={`btn sm ${mode === 'login' ? 'primary' : 'ghost'}`} onClick={() => setMode('login')}>登入</button>
            <button type="button" className={`btn sm ${mode === 'register' ? 'primary' : 'ghost'}`} onClick={() => setMode('register')}>註冊</button>
          </div>
          <label className="field">使用者名稱
            <input autoFocus value={username} onChange={(e) => setUsername(e.target.value)} placeholder="2~32 字，中英數字" required />
          </label>
          <label className="field">密碼
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="至少 4 碼" required minLength={4} />
          </label>
          {err && <div className="alert error" style={{ padding: '.3rem .5rem', fontSize: '.8rem' }}>{err}</div>}
          <div className="row between">
            <button type="submit" className="btn primary sm" disabled={busy}>{mode === 'register' ? '建立帳號' : '登入'}</button>
            <button type="button" className="btn sm ghost" onClick={() => setOpen(false)}>取消</button>
          </div>
          <div className="tiny muted">登入後才能把學習計畫、收藏存到伺服器並在其他裝置載入。</div>
        </form>
      )}
    </div>
  )
}
