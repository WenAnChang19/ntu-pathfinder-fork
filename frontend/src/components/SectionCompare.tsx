import type { Section, SectionCompare as SectionCompareT } from '../api'
import { Stars, Workload } from './shared'

const GRADE_COLORS = ['#1f4e9c', '#0e8f6e', '#b7791f', '#c03a2b', '#6b4fa0', '#4a5a78']

/** 同課號不同老師：把每個流水號的時段、評分方式、負擔、學生評價並排比較。 */
export default function SectionCompare({ data, onPick }: {
  data: SectionCompareT
  onPick?: (serial: string) => void
}) {
  const secs = data.sections
  if (secs.length < 2) {
    return (
      <div className="card">
        <h3>同課號不同老師</h3>
        <div className="muted small">
          目前資料中這門課只有一班（{secs[0]?.instructor || '教師未定'}）。{secs[0]?.note}
        </div>
      </div>
    )
  }

  const best = (key: keyof Section, dir: 'max' | 'min') => {
    const vals = secs.map((s) => s[key]).filter((v): v is number => typeof v === 'number')
    if (!vals.length) return null
    return dir === 'max' ? Math.max(...vals) : Math.min(...vals)
  }
  const bestRating = best('avg_rating', 'max')
  const bestWorkload = best('workload', 'min')
  const bestExam = best('exam_weight', 'min')
  const cls = (v: unknown, target: number | null) => (target !== null && v === target ? 'best' : '')

  return (
    <div className="card">
      <div className="row between">
        <h3>同課號不同老師（{data.course.code} · {secs.length} 個流水號）</h3>
        <span className="tiny muted">綠底 = 該項目最佳</span>
      </div>
      {data.highlights.length > 0 && (
        <div className="row mb" style={{ gap: '.4rem', flexWrap: 'wrap' }}>
          {data.highlights.map((h) => (
            <span key={h.label} className="tag accent">{h.label}：{h.instructor}（{h.serial}）</span>
          ))}
        </div>
      )}
      <div className="table-wrap">
        <table className="table section-table">
          <thead>
            <tr>
              <th>流水號 / 班次</th>
              <th>授課教師</th>
              <th>時間</th>
              <th>評分方式</th>
              <th>負擔</th>
              <th>學生評價</th>
              <th>名額 / 語言</th>
            </tr>
          </thead>
          <tbody>
            {secs.map((s) => (
              <tr key={s.serial ?? s.class_no}>
                <td><span className="serial">{s.serial ?? '—'}</span><div className="tiny muted">{s.class_no} 班 · {s.term}學期</div></td>
                <td>
                  <b>{s.instructor}</b>
                  {s.teaching_style && <div className="tiny muted" style={{ maxWidth: 220 }}>{s.teaching_style}</div>}
                </td>
                <td className="small">{s.slot_text}</td>
                <td className={cls(s.exam_weight, bestExam)}>
                  <div className="grading-bar" title={s.grading.map((g) => `${g.item} ${g.weight}%`).join('、')}>
                    {s.grading.map((g, i) => <i key={g.item} style={{ width: `${g.weight}%`, background: GRADE_COLORS[i % GRADE_COLORS.length] }} />)}
                  </div>
                  <div className="tiny">{s.grading.map((g) => `${g.item} ${g.weight}%`).join(' · ')}</div>
                  <div className="tiny muted">考試佔 {s.exam_weight}%</div>
                </td>
                <td className={cls(s.workload, bestWorkload)}>
                  <Workload value={s.workload} />
                  {s.avg_workload ? <div className="tiny muted">學生評 {s.avg_workload}</div> : null}
                </td>
                <td className={cls(s.avg_rating, bestRating)}>
                  <Stars value={s.avg_rating} />
                  <div className="tiny muted">{s.review_count} 則</div>
                  {onPick && s.serial && (
                    <button className="btn xs ghost" onClick={() => onPick(s.serial!)}>看這班評價</button>
                  )}
                </td>
                <td className="small">{s.capacity || '—'} 人<div className="tiny muted">{s.language}</div></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="tiny muted mt">流水號、時段與評分比例為人工整理的示意資料，選課前請以臺大課程網為準。</div>
    </div>
  )
}
