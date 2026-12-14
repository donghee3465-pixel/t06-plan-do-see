const dateFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit'
});

class InputError extends Error {}
function check(condition, message) { if (!condition) throw new InputError(message); }
function field(value, label, limit, required = true) {
  const result = typeof value === 'string' ? value.trim() : '';
  check(result.length <= limit && (!required || result.length), label + '을(를) 확인하세요.');
  return result;
}
function day(value) {
  const time = new Date(value + 'T00:00:00Z');
  check(/^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(+time) &&
    time.toISOString().slice(0,10) === value, '날짜를 확인하세요.');
  return value;
}
function instant(value) {
  check(typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/.test(value),
    '시간대가 포함된 시작·종료 시각을 입력하세요.');
  day(value.slice(0, 10));
  const result = new Date(value);
  check(Number.isFinite(+result), '시각을 확인하세요.');
  return result.toISOString();
}
function estimate(value) {
  check(typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 1000000,
    '예상 시간을 0 이상의 정수(분)로 입력하세요.');
  return value;
}
function priority(value) {
  check(['low', 'normal', 'high'].includes(value), '우선순위를 선택하세요.');
  return value;
}
const headers = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"
};
function json(data, status = 200, extras = {}) {
  return Response.json(data, {status, headers: {...headers, ...extras}});
}
const statements = [
  'SELECT * FROM plans WHERE deleted_at IS NULL ORDER BY start_date,id',
  'SELECT t.* FROM tasks t JOIN plans p ON p.id=t.plan_id WHERE p.deleted_at IS NULL AND t.deleted_at IS NULL ORDER BY t.due,t.id',
  'SELECT r.* FROM runs r JOIN tasks t ON t.id=r.task_id JOIN plans p ON p.id=t.plan_id WHERE p.deleted_at IS NULL AND t.deleted_at IS NULL ORDER BY r.ended_at DESC,r.id',
  'SELECT v.* FROM plan_versions v JOIN plans p ON p.id=v.plan_id WHERE p.deleted_at IS NULL ORDER BY v.id DESC',
  'SELECT r.* FROM reviews r JOIN plans p ON p.id=r.plan_id WHERE p.deleted_at IS NULL ORDER BY r.saved_at DESC',
  'SELECT c.* FROM completions c JOIN tasks t ON t.id=c.task_id JOIN plans p ON p.id=t.plan_id WHERE p.deleted_at IS NULL AND t.deleted_at IS NULL ORDER BY c.completed_at DESC,c.request_key'
];
const archiveTables = ['plans','tasks','runs','plan_versions','reviews','completions'];
async function snapshot(db, archive = false) {
  const queries = archive ? archiveTables.map(table => 'SELECT * FROM ' + table + ' ORDER BY 1') : statements;
  const rows = await db.batch(queries.map(sql => db.prepare(sql)));
  return {
    ...Object.fromEntries(archiveTables.map((key, index) => [key, rows[index].results])),
    today: dateFormat.format(new Date()), timezone: 'Asia/Seoul', duration_unit: 'minute'
  };
}
async function mutate(db, data) {
  const query = (sql, ...args) => db.prepare(sql).bind(...args);
  const now = new Date().toISOString();
  const id = typeof data.id === 'string' ? data.id : '';
  async function execute(sql, ...params) {
    const result = await query(sql, ...params).run();
    return {changed: result.meta.changes > 0};
  }
  async function update(sql, ...params) {
    const result = await execute(sql, ...params);
    check(result.changed, '해당 항목을 찾을 수 없습니다.');
    return result;
  }
  const taskActive = 'deleted_at IS NULL AND plan_id IN (SELECT id FROM plans WHERE deleted_at IS NULL)';
  switch (data.action) {
    case 'save-plan': {
      const values = [field(data.title,'계획 이름',140), day(data.start_date), day(data.end_date),
        priority(data.priority), field(data.success,'성공 기준',2000), estimate(data.estimate)];
      check(values[1] <= values[2], '종료일은 시작일과 같거나 이후여야 합니다.');
      if (!id) return execute('INSERT INTO plans VALUES(?,?,?,?,?,?,?,NULL,?)', crypto.randomUUID(), ...values, now);
      return update('UPDATE plans SET title=?,start_date=?,end_date=?,priority=?,success=?,estimate=?,updated_at=? WHERE id=? AND deleted_at IS NULL', ...values, now, id);
    }
    case 'delete-plan':
      return update('UPDATE plans SET deleted_at=? WHERE id=? AND deleted_at IS NULL', now, id);
    case 'save-task': {
      const values = [field(data.title,'할 일 이름',140), day(data.due), priority(data.priority),
        field(data.tags,'태그',250,false), estimate(data.estimate)];
      if (id) return update('UPDATE tasks SET title=?,due=?,priority=?,tags=?,estimate=? WHERE id=? AND ' + taskActive, ...values, id);
      return update('INSERT INTO tasks SELECT ?,id,?,?,?,?,?,0,NULL FROM plans WHERE id=? AND deleted_at IS NULL',
        crypto.randomUUID(), ...values, data.plan_id);
    }
    case 'delete-task':
      return update('UPDATE tasks SET deleted_at=? WHERE id=? AND ' + taskActive, now, id);
    case 'complete-task': {
      const key = field(data.request_key,'요청 키',100);
      // The UNIQUE request key and trigger check completion atomically in SQLite.
      return execute('INSERT OR IGNORE INTO completions SELECT ?,id,? FROM tasks WHERE id=? AND ' + taskActive, key, now, id);
    }
    case 'undo-task':
      return update('UPDATE tasks SET done=0 WHERE id=? AND ' + taskActive, id);
    case 'save-run': {
      const started = instant(data.started_at);
      const ended = instant(data.ended_at);
      const minutes = (Date.parse(ended) - Date.parse(started)) / 60000;
      check(minutes >= 0 && Number.isInteger(minutes), '종료 시각과 시작 시각의 차이를 분 단위로 확인하세요.');
      const values = [started,ended,minutes,field(data.blocker,'막힘 사유',1500,false),field(data.note,'실행 메모',1500,false)];
      if (id) return update('UPDATE runs SET started_at=?,ended_at=?,minutes=?,blocker=?,note=? WHERE id=? AND task_id IN (SELECT id FROM tasks WHERE ' + taskActive + ')', ...values,id);
      return update('INSERT INTO runs SELECT ?,id,?,?,?,?,?,\'\' FROM tasks WHERE id=? AND ' + taskActive, crypto.randomUUID(), ...values,data.task_id);
    }
    case 'delete-run':
      return update('DELETE FROM runs WHERE id=? AND task_id IN (SELECT id FROM tasks WHERE ' + taskActive + ')',id);
    case 'save-review': {
      const improvement = field(data.improvement,'개선점',1500);
      const next = data.next_plan_id || null;
      check(!next || next !== data.plan_id, '다른 계획을 선택하세요.');
      return update(`INSERT INTO reviews SELECT id,?,?,? FROM plans WHERE id=? AND deleted_at IS NULL
        AND (? IS NULL OR EXISTS (SELECT 1 FROM plans WHERE id=? AND deleted_at IS NULL))
        ON CONFLICT(plan_id) DO UPDATE SET improvement=excluded.improvement,next_plan_id=excluded.next_plan_id,saved_at=excluded.saved_at`, improvement,next,now,data.plan_id,next,next);
    }
    default: throw new InputError('지원하지 않는 작업입니다.');
  }
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    try {
      if (url.pathname === '/api/state' && request.method === 'GET') return json(await snapshot(env.DB));
      if (url.pathname === '/api/export' && request.method === 'GET') {
        return json(await snapshot(env.DB, true), 200,
          {'Content-Disposition':'attachment; filename="pds-diary.json"'});
      }
      if (url.pathname === '/api/edit' && request.method === 'POST') {
        check(request.headers.get('Origin') === url.origin, '페이지를 다시 열어 같은 주소에서 요청하세요.');
        check(request.headers.get('Content-Type')?.startsWith('application/json'), '요청 형식을 확인하세요.');
        const body = await request.text();
        check(body.length <= 16000, '입력 내용이 너무 깁니다.');
        let data;
        try { data = JSON.parse(body); } catch { throw new InputError('요청 형식을 확인하세요.'); }
        check(data && typeof data === 'object', '요청 형식을 확인하세요.');
        return json(await mutate(env.DB, data));
      }
      if (url.pathname.startsWith('/api/')) return json({error:'요청한 주소가 없습니다.'}, 404);
      if (!['GET','HEAD'].includes(request.method)) return json({error:'지원하지 않는 요청입니다.'}, 405);
      const asset = await env.ASSETS.fetch(request);
      const assetHeaders = new Headers(asset.headers);
      for (const [name, value] of Object.entries(headers)) assetHeaders.set(name, value);
      return new Response(asset.body, {status: asset.status, headers: assetHeaders});
    } catch (error) {
      if (error instanceof InputError) return json({error:error.message},400);
      return json({error:'서버 저장소에 연결할 수 없습니다. 잠시 뒤 다시 시도하세요.'},500);
    }
  }
};

