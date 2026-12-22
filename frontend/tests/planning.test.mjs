import { test } from 'node:test'
import assert from 'node:assert/strict'
import { nextCourses, initialTerms, defaults, termAt, mergeWanted, planPayload, restorePlan, defaultLimits } from '../src/planning.ts'

const state = {
  semesters: [termAt(2)],
  completed: [],
  settings: { max_credits: 9, workload_limit: 8 },
}
const course = (id, extra = {}) => ({
  id,
  department: '電機系',
  credits: 3,
  suggested_year: 1,
  terms: ['上'],
  workload: 3,
  slots: [],
  prerequisites: [],
  ...extra,
})
const ids = (courses, plan = state) => nextCourses(courses, courses, plan).added.map((c) => c.id)

test('legacy start term and final term limits', () => {
  assert.equal(defaults(state).start, 2)
  assert.deepEqual(initialTerms({ start: 7, end: 7 }), [termAt(7)])
})

test('path imports keep manual selections and order, skip completed and duplicate courses', () => {
  const wanted = ['manual', 'b']
  const incoming = ['a', 'b', 'c', 'c', 'd']
  const result = mergeWanted(wanted, ['a'], incoming)
  assert.deepEqual(result, ['manual', 'b', 'c', 'd'])
  assert.deepEqual(mergeWanted(result, ['a'], incoming), result)
  assert.deepEqual(mergeWanted(result, ['a', 'c'], []), ['manual', 'b', 'd'])
  assert.deepEqual(wanted, ['manual', 'b'])
})

test('save and load restore all three pages and keep extra fields out of checkPlan limits', () => {
  const plan = {
    owner: 'student', planId: 7, planName: 'Test', pathId: 'ai',
    completed: ['a'], wanted: ['b', 'c'],
    semesters: [{ ...termAt(2), course_ids: ['b'] }, termAt(3)],
    profile: { start: 2, end: 7, department: 'EE', cap: 12 },
    unscheduled: [{ course_id: 'c', reason: 'conflict' }],
    settings: { min_credits: 0, max_credits: 18, workload_limit: 10 },
  }
  const saved = JSON.parse(JSON.stringify({ id: plan.planId, ...planPayload(plan) }))
  assert.deepEqual(restorePlan(saved), plan)
})

test('older plans load without a wishlist and preserve scheduled courses and limits', () => {
  const semesters = [{ ...termAt(1), course_ids: ['b'] }]
  const loaded = restorePlan({ completed_course_ids: ['a'], semesters, settings: { max_credits: 19 } })
  assert.deepEqual(loaded.completed, ['a'])
  assert.deepEqual(loaded.wanted, [])
  assert.deepEqual(loaded.semesters, semesters)
  assert.deepEqual(loaded.settings, { ...defaultLimits, max_credits: 19 })
})
test('exclude unavailable, completed and planned courses, check both kinds of prerequisite', () => {
  const courses = [
    course('a'),
    course('b'),
    course('c', { terms: ['下'] }),
    course('d', { prerequisites: [{ course_id: 'b', type: 'suggested' }] }),
    course('e', { prerequisites: [{ course_id: 'b', type: 'hard' }] }),
    course('f', { prerequisites: [{ course_id: 'a', type: 'hard' }] }),
  ]
  assert.deepEqual(
    ids(courses, { ...state, completed: ['a'], semesters: [{ ...termAt(2), course_ids: ['b'] }] }),
    ['f'],
  )
})
test('avoid time clashes and respect workload and user credit budget', () => {
  const slots = [{ day: 1, periods: [2, 3] }]
  const courses = [course('a', { slots }), course('b', { slots }), course('c'), course('d')]
  assert.deepEqual(ids(courses), ['a', 'c'])
  assert.deepEqual(ids(courses, { ...state, profile: { ...defaults(state), cap: 4 } }), ['a'])
})
