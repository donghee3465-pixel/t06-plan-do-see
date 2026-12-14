import assert from 'node:assert/strict';
import {test} from 'node:test';
import {calendarDate, recordsByDay} from '../public/view-data.mjs';

test('calendar crosses months and years while keeping calendar dates stable', () => {
  assert.equal(calendarDate('2024-02-28',1),'2024-02-29');
  assert.equal(calendarDate('2024-02-29',1),'2024-03-01');
  assert.equal(calendarDate('2026-01-01',-1),'2025-12-31');
  assert.equal(calendarDate('2026-12-31',0,1),'2027-01-01');
});

test('diary groups selected plan data using Seoul dates and end-only checkpoints', () => {
  const task = {id:'task',due:'2026-01-02'};
  const run = {task_id:'task',started_at:'2026-01-01T15:00:00Z',ended_at:'2026-01-02T15:00:00Z'};
  const checkpoint = {task_id:'task',ended_at:'2026-01-02T15:00:00Z'};
  const other = {task_id:'another-plan',started_at:'2026-01-04T01:00:00Z'};
  const days = recordsByDay([task],[run,checkpoint,other]);
  assert.deepEqual(days.get('2026-01-02'),{tasks:[task],runs:[run]});
  assert.deepEqual(days.get('2026-01-03'),{tasks:[],runs:[checkpoint]});
  assert.equal(days.has('2026-01-04'),false);
});

