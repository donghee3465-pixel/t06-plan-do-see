CREATE TABLE IF NOT EXISTS plans (
  id TEXT PRIMARY KEY, title TEXT NOT NULL, start_date TEXT NOT NULL, end_date TEXT NOT NULL,
  priority TEXT NOT NULL CHECK(priority IN ('low','normal','high')), success TEXT NOT NULL,
  estimate INTEGER CHECK(estimate >= 0), deleted_at TEXT, updated_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS plan_versions (
  id INTEGER PRIMARY KEY, plan_id TEXT NOT NULL REFERENCES plans(id),
  saved_at TEXT NOT NULL, snapshot TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY, plan_id TEXT NOT NULL REFERENCES plans(id), title TEXT NOT NULL,
  due TEXT NOT NULL, priority TEXT NOT NULL CHECK(priority IN ('low','normal','high')),
  tags TEXT NOT NULL, estimate INTEGER CHECK(estimate >= 0),
  done INTEGER NOT NULL DEFAULT 0 CHECK(done IN (0,1)), deleted_at TEXT
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS completions (
  request_key TEXT PRIMARY KEY, task_id TEXT NOT NULL REFERENCES tasks(id),
  completed_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS protect_completed_request
BEFORE INSERT ON completions WHEN (SELECT done FROM tasks WHERE id = NEW.task_id) = 1
BEGIN
  SELECT RAISE(IGNORE);
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS mark_task_completed AFTER INSERT ON completions
BEGIN
  UPDATE tasks SET done=1 WHERE id=NEW.task_id;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS preserve_plan_update BEFORE UPDATE ON plans
WHEN NEW.deleted_at IS NULL
BEGIN
  INSERT INTO plan_versions(plan_id,saved_at,snapshot) VALUES(OLD.id,NEW.updated_at,
    json_object('title',OLD.title,'start_date',OLD.start_date,'end_date',OLD.end_date,
      'priority',OLD.priority,'success',OLD.success,'estimate',OLD.estimate));
END;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS runs (
  id TEXT PRIMARY KEY, task_id TEXT NOT NULL REFERENCES tasks(id),
  started_at TEXT, ended_at TEXT, minutes INTEGER CHECK(minutes >= 0),
  blocker TEXT NOT NULL, note TEXT NOT NULL, source TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS reviews (
  plan_id TEXT PRIMARY KEY REFERENCES plans(id), improvement TEXT NOT NULL,
  next_plan_id TEXT REFERENCES plans(id), saved_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS tasks_plan ON tasks(plan_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS runs_task ON runs(task_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS versions_plan ON plan_versions(plan_id);
--> statement-breakpoint

