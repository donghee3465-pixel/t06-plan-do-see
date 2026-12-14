export function summarize(tasks, runs, today) {
  const ids = new Set(tasks.map(task => task.id));
  const included = runs.filter(run => ids.has(run.task_id));
  const blockedIds = new Set(included.filter(run => run.blocker.trim()).map(run => run.task_id));
  const expected = tasks.reduce((sum, task) => sum + (task.estimate ?? 0), 0);
  const actual = included.reduce((sum, run) => sum + (run.minutes ?? 0), 0);
  return {
    planned: {value:tasks.length, tasks},
    done: {value:tasks.filter(task => task.done).length,tasks:tasks.filter(task => task.done)},
    late: {value:tasks.filter(task => !task.done && task.due < today).length,tasks:tasks.filter(task => !task.done && task.due < today)},
    blocked: {value:blockedIds.size,runs:included.filter(run => run.blocker.trim())},
    expected: {value:expected,tasks},
    actual: {value:actual,runs:included},
    difference: {value:actual-expected,tasks,runs:included}
  };
}

const rank = {high:0,normal:1,low:2};
export function selectTasks(tasks, search, condition, sort, today) {
  const query = search.trim().toLocaleLowerCase('ko');
  const conditions = {
    all: () => true, open: task => !task.done,
    done: task => task.done, late: task => !task.done && task.due < today
  };
  const primary = {
    due: (a,b) => a.due.localeCompare(b.due),
    priority: (a,b) => rank[a.priority]-rank[b.priority],
    title: (a,b) => a.title.localeCompare(b.title,'ko'),
    estimate: (a,b) => (a.estimate ?? Infinity) - (b.estimate ?? Infinity)
  };
  return tasks.filter(task => (task.title+' '+task.tags).toLocaleLowerCase('ko').includes(query) && conditions[condition](task))
    .sort((a,b) => primary[sort](a,b) || a.due.localeCompare(b.due) || a.id.localeCompare(b.id));
}


const seoulDay = new Intl.DateTimeFormat('sv-SE', {
  timeZone:'Asia/Seoul', year:'numeric', month:'2-digit', day:'2-digit'
});

export function calendarDate(day, days = 0, months = 0) {
  const date = new Date(day + 'T00:00:00Z');
  if (months) {
    date.setUTCDate(1);
    date.setUTCMonth(date.getUTCMonth() + months);
  }
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0,10);
}

export function recordsByDay(tasks, runs) {
  const entries = new Map();
  const taskIds = new Set(tasks.map(task => task.id));
  function entry(day) {
    if (!entries.has(day)) entries.set(day, {tasks:[],runs:[]});
    return entries.get(day);
  }
  for (const task of tasks) entry(task.due).tasks.push(task);
  for (const run of runs) {
    const timestamp = run.started_at || run.ended_at;
    // A retrospective record can use its verified end checkpoint.
    if (timestamp && taskIds.has(run.task_id)) entry(seoulDay.format(new Date(timestamp))).runs.push(run);
  }
  return entries;
}
