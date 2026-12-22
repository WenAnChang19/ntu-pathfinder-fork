import type { Course, Semester } from './api'
import type { PlannerState } from './store'

export const labels = [...'一二三四五六'].flatMap((y) => [`大${y}上`, `大${y}下`])
export type Profile = { start: number; end: number; department: string; cap: number }
export function termAt(index: number): Semester {
  return { label: labels[index], term: index % 2 ? '下' : '上', course_ids: [] }
}
export function defaults(state: PlannerState): Profile {
  const start = Math.max(0, labels.indexOf(state.semesters[0]?.label))
  return (
    state.profile ?? {
      start,
      end: Math.min(11, Math.max(7, start + state.semesters.length - 1)),
      department: '',
      cap: Math.min(15, state.settings.max_credits),
    }
  )
}
export function initialTerms(profile: Profile) {
  return labels
    .slice(profile.start, Math.min(profile.end + 1, profile.start + 2))
    .map((_, i) => termAt(profile.start + i))
}
export function nextCourses(path: Course[], catalog: Course[], state: PlannerState) {
  const profile = defaults(state)
  const target = termAt(profile.start)
  const index = state.semesters.findIndex((s) => s.label === target.label && s.term === target.term)
  const existing = state.semesters[index]?.course_ids ?? []
  const planned = new Set(state.semesters.flatMap((s) => s.course_ids))
  const current = catalog.filter((c) => existing.includes(c.id))
  const selected = [...current]
  const added: Course[] = []
  const priority = (c: Course) =>
    path.filter((x) => !state.completed.includes(x.id) && x.prerequisites.some((p) => p.course_id === c.id))
      .length
  const candidates = path.filter(
    (c) =>
      !planned.has(c.id) &&
      !state.completed.includes(c.id) &&
      (!c.terms.length || c.terms.includes(target.term)) &&
      c.prerequisites.every((p) => state.completed.includes(p.course_id)),
  )
  candidates.sort(
    (a, b) =>
      a.suggested_year - b.suggested_year ||
      priority(b) - priority(a) ||
      Number(b.department === profile.department) - Number(a.department === profile.department),
  )
  for (const c of candidates) {
    if (
      selected.reduce((n, x) => n + x.credits, c.credits) >
        Math.min(profile.cap, state.settings.max_credits) ||
      selected.reduce((n, x) => n + x.workload, c.workload) > state.settings.workload_limit
    )
      continue
    if (
      selected.some((x) =>
        x.slots.some((s) =>
          c.slots.some((t) => s.day === t.day && s.periods.some((p) => t.periods.includes(p))),
        ),
      )
    )
      continue
    selected.push(c)
    added.push(c)
  }
  return { index, added, target, existing: current }
}
