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

