import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {openDatabase,startServer} from '../local.mjs';
import {selectTasks,summarize} from '../public/view-data.mjs';

test('SQLite persists plan history, actual diary data, edits, completion and export', async () => {
  const dir = mkdtempSync(join(tmpdir(),'t06-test-'));
  const file = join(dir,'fixture.sqlite');
  let database = openDatabase(file,readFileSync(new URL('./fixture.sql',import.meta.url),'utf8'));
  let server = await startServer(database.db);
  const end = async () => {
    await new Promise(resolve => server.close(resolve));
    database.close();
  };
  let base = 'http://127.0.0.1:'+server.address().port;
  const get = async name => (await fetch(base+'/api/'+name)).json();
  const post = data => fetch(base+'/api/edit',{method:'POST',headers:{'Content-Type':'application/json',Origin:base},body:JSON.stringify(data)});
  const edit = async data => {
    const result = await post(data);
    assert.equal(result.status,200,await result.clone().text());
    return result.json();
  };
  try {
    const html = await fetch(base);
    assert.match(await html.text(),/지금은 로그인이 없어/);
    assert.match(html.headers.get('content-security-policy'),/script-src 'self'/);
    const before = await get('state');
    const plan = before.plans[0];
    assert.equal(plan.id,'fixture');
    assert.equal(before.tasks.length,1);
    assert.equal(before.runs.length,1);
    assert.equal(before.reviews[0].next_plan_id,'fixture-next');
    const injection = '<script>window.__injected = true</script>';
    await edit({...plan,action:'save-plan',title:injection,estimate:220});
    await edit({action:'save-task',plan_id:plan.id,title:'테스트 작업',tags:'검색',priority:'high',due:'2026-12-01',estimate:60});
    let state = await get('state');
    const added = state.tasks.find(task => task.title==='테스트 작업');
    assert.equal(state.plans[0].title,injection);
    assert.deepEqual(JSON.parse(state.plan_versions[0].snapshot),{
      title:plan.title,start_date:plan.start_date,end_date:plan.end_date,priority:plan.priority,success:plan.success,estimate:null
    });
    await edit({...added,action:'save-task',title:'수정한 작업'});
    await edit({action:'save-run',task_id:added.id,started_at:'2026-12-02T10:00+09:00',ended_at:'2026-12-02T10:35+09:00',blocker:'막힘 기록',note:injection});
    assert.equal((await get('state')).plans[0].estimate,220);
    const completed = await Promise.all(['same','same','other'].map(request_key => edit({action:'complete-task',id:added.id,request_key})));
    assert.equal(completed.filter(item => item.changed).length,1);
    state = await get('state');
    assert.equal(state.completions.length,1);
    assert.equal(state.tasks.find(task => task.id===added.id).done,1);
    await edit({action:'undo-task',id:added.id});
    await edit({action:'complete-task',id:added.id,request_key:'same'});
    state = await get('state');
    assert.equal(state.tasks.find(task => task.id===added.id).done,0);
    const overview = summarize(state.tasks,state.runs,'2026-12-14');
    assert.deepEqual(Object.values(overview).map(item => item.value),[2,0,2,1,65,45,-20]);
    assert.equal(selectTasks(state.tasks,'검색','late','priority','2026-12-14')[0].id,added.id);
    await edit({action:'delete-task',id:added.id});
    const exported = await fetch(base+'/api/export');
    assert.match(exported.headers.get('content-disposition'),/pds-diary\.json/);
    const archive = await exported.json();
    assert.ok(archive.tasks.find(task => task.id===added.id).deleted_at);
    assert.equal(archive.runs.find(run => run.task_id===added.id).minutes,35);
    assert.equal(archive.runs.find(run => run.task_id===added.id).started_at,'2026-12-02T01:00:00.000Z');
    const saved = await get('state');
    await end();
    database = openDatabase(file);
    server = await startServer(database.db);
    base = 'http://127.0.0.1:'+server.address().port;
    assert.deepEqual(await get('state'),saved);
  } finally {
    if (server.listening) await end();
    rmSync(dir,{recursive:true,force:true});
  }
});

