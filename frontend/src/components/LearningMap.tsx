import { useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  Background, Controls, Handle, MarkerType, Position, ReactFlow,
  type Edge, type Node, type NodeProps,
} from '@xyflow/react'
import type { Course, PathDetail } from '../api'
import { useStore } from '../store'
import './LearningMap.css'

const labels = {
  done: '已修畢',
  planned: '已排入計畫',
  available: '已符合先修條件',
  suggested: '建議先補強',
  locked: '缺少必要先修',
}
type Status = keyof typeof labels
type MapNode = Node<{ course: Course; status: Status; selected: boolean }, 'course'>

function CourseNode({ data }: NodeProps<MapNode>) {
  const { course, status, selected } = data
  return (
    <div className={`map-node ${status}${selected ? ' selected' : ''}`} title={course.description}>
      <Handle type="target" position={Position.Left} style={{ opacity: 0 }} />
      <div className="n">{course.name}</div>
      <div className="c">{course.code} · {course.credits} 學分 · {course.level}</div>
      <div className="c">{labels[status]}</div>
      <Handle type="source" position={Position.Right} style={{ opacity: 0 }} />
    </div>
  )
}

const nodeTypes = { course: CourseNode }

export default function LearningMap({ path, mobile, selectedId, onSelect, children }: {
  path: PathDetail
  mobile: boolean
  selectedId: string | null
  onSelect: (id: string | null) => void
  children: ReactNode
}) {
  const { state } = useStore()
  const [expanded, setExpanded] = useState(false)
  useEffect(() => {
    if (!expanded) return
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('.course-sheet[open]')) setExpanded(false)
    }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [expanded])

  const { nodes, edges, stages } = useMemo(() => {
    const completed = new Set(state.completed)
    const planned = new Set(state.semesters.flatMap(s => s.course_ids))
    const byId = new Map(path.courses.map(c => [c.id, c]))
    const stages = path.stages.map(stage => ({
      label: stage.label,
      courses: stage.course_ids.flatMap(id => {
        const course = byId.get(id)
        byId.delete(id)
        return course ? [course] : []
      }),
    }))
    if (byId.size) stages.push({ label: '其他推薦課程', courses: [...byId.values()] })

    const related = new Set([selectedId])
    const edges: Edge[] = path.edges.map(e => {
      const active = selectedId === e.source || selectedId === e.target
      if (active) {
        related.add(e.source)
        related.add(e.target)
      }
      const hard = e.type === 'hard'
      const stroke = hard ? '#1f4e9c' : '#627189'
      return {
        id: `${e.source}-${e.target}`,
        source: e.source, target: e.target,
        style: { stroke, strokeWidth: active ? 3 : 1.7, strokeDasharray: hard ? undefined : '6 4', opacity: selectedId && !active ? 0.12 : 1 },
        markerEnd: { type: MarkerType.ArrowClosed, color: stroke },
      }
    })
    const nodes: MapNode[] = stages.flatMap((stage, col) => stage.courses.map((course, row): MapNode => {
      const missing = course.prerequisites.filter(p => !completed.has(p.course_id))
      let status: Status = 'available'
      if (completed.has(course.id)) status = 'done'
      else if (planned.has(course.id)) status = 'planned'
      else if (missing.some(p => p.type === 'hard')) status = 'locked'
      else if (missing.length) status = 'suggested'
      return {
        id: course.id, type: 'course',
        position: { x: col * 230, y: row * 125 },
        style: { opacity: selectedId && !related.has(course.id) ? 0.32 : 1 },
        data: { course, status, selected: selectedId === course.id },
      }
    }))
    return { nodes, edges, stages }
  }, [path, state.completed, state.semesters, selectedId])

  const byId = new Map(nodes.map(n => [n.id, n.data]))
  return (
    <div className={`detail-layout course-map${expanded ? ' expanded' : ''}`}>
      <div>
        <div className="row between map-tools">
          {selectedId ? <button className="btn sm" onClick={() => onSelect(null)}>清除聚焦</button>
            : <span className="small muted">點選課程查看先修與後續課程</span>}
          <button className="btn sm" aria-pressed={expanded} onClick={() => setExpanded(!expanded)}>
            {expanded ? '退出全螢幕' : '全螢幕'}
          </button>
        </div>
        {mobile ? (
          <div className="vertical-map">
            {stages.map(stage => stage.courses.length > 0 && (
              <section key={stage.label}>
                <h4>{stage.label}</h4>
                {stage.courses.map(c => {
                  const { status, selected } = byId.get(c.id)!
                  const prior = path.edges.find(e => e.source === c.id && e.target === selectedId)
                  const next = path.edges.find(e => e.target === c.id && e.source === selectedId)
                  const relation = prior ? (prior.type === 'hard' ? '必要先修' : '建議先修') : next ? '後續課程' : ''
                  return (
                    <button key={c.id} aria-pressed={selected} onClick={() => onSelect(c.id)}
                      className={`map-node ${status}${selected ? ' selected' : selectedId && !relation ? ' dim' : ''}`}>
                      <span className="row between"><b>{c.name}</b>{relation && <span className="tag primary">{relation}</span>}</span>
                      <span className="small">{c.credits} 學分 · {labels[status]}</span>
                      {c.prerequisites.map(p => (
                        <span className="pre-line" key={p.course_id}>{p.type === 'hard' ? '必要' : '建議'}先修 ← {byId.get(p.course_id)?.course.name ?? p.course_id}</span>
                      ))}
                    </button>
                  )
                })}
              </section>
            ))}
          </div>
        ) : (
          <>
            <div className="map-wrap">
              <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} fitView
                fitViewOptions={{ padding: 0.1 }} nodesDraggable={false} nodesConnectable={false}
                onPaneClick={() => onSelect(null)} onNodeClick={(_, n) => onSelect(n.id)} minZoom={0.25}>
                <Background gap={18} color="#e6eaf2" />
                <Controls showInteractive={false} />
              </ReactFlow>
            </div>
            <div className="legend">
              {Object.entries(labels).map(([key, label]) => <span key={key}><i className={key} />{label}</span>)}
              <span><span className="edge" style={{ borderColor: '#1f4e9c' }} />硬性先修</span>
              <span><span className="edge dashed" />建議先修</span>
            </div>
          </>
        )}
      </div>
      {!mobile && <aside className="side-panel">{children}</aside>}
    </div>
  )
}
