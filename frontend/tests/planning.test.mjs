import { test } from 'node:test'
import assert from 'node:assert/strict'
import { nextCourses, initialTerms, defaults, termAt } from '../src/planning.ts'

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
