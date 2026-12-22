import type { Course, Plan, Semester } from './api'
import type { PlannerState } from './store'

export const labels = [...'一二三四五六'].flatMap((y) => [`大${y}上`, `大${y}下`])
export type Profile = { start: number; end: number; department: string; cap: number }

export const defaultLimits = { min_credits: 12, max_credits: 25, workload_limit: 18 }

/** 保留原本的順序，同一門課即使出現在多條路徑也只加入一次。 */
export function mergeWanted(wanted: string[], completed: string[], incoming: string[]) {
  const done = new Set(completed)
  return [...new Set([...wanted, ...incoming])].filter((id) => !done.has(id))
}

export function wantedForSemester(state: PlannerState, byId: Map<string, Course>, semesterIndex: number) {
  return state.wanted.flatMap((id) => {
    const course = byId.get(id)
    if (!course || state.completed.includes(id)) return []
    const current = state.semesters.findIndex((sem) => sem.course_ids.includes(id))
    if (current === semesterIndex) return []
    return [{ course, from: state.semesters[current]?.label }]
  })
}

/** 伺服器的 settings 是 JSON；載入後把清單和排課限制分開，避免送入排課檢查。 */
export function planPayload(state: PlannerState): Omit<Plan, 'id' | 'created_at' | 'updated_at'> {
  return {
    owner: state.owner,
    name: state.planName.trim(),
    path_id: state.pathId,
    completed_course_ids: state.completed,
    semesters: state.semesters,
    settings: {
      ...state.settings,
      wanted_course_ids: state.wanted,
      profile: state.profile,
      unscheduled: state.unscheduled,
    },
  }
}

export function restorePlan(plan: Plan): PlannerState {
  const { wanted_course_ids, profile, unscheduled, min_credits, max_credits, workload_limit } = plan.settings
  return {
    owner: plan.owner,
    planName: plan.name,
    planId: plan.id,
    pathId: plan.path_id,
    completed: plan.completed_course_ids,
    wanted: mergeWanted([], plan.completed_course_ids, wanted_course_ids ?? []),
    semesters: plan.semesters,
    profile,
    unscheduled,
    settings: {
      min_credits: min_credits ?? defaultLimits.min_credits,
      max_credits: max_credits ?? defaultLimits.max_credits,
      workload_limit: workload_limit ?? defaultLimits.workload_limit,
    },
  }
}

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
