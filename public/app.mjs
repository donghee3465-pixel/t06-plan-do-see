import {calendarDate, recordsByDay, selectTasks, summarize} from './view-data.mjs';

const $ = id => document.getElementById(id);
const title = {low:'낮음',normal:'보통',high:'높음'};
const minutes = value => value == null ? '미기록' : value + '분';
const fmt = new Intl.DateTimeFormat('sv-SE', {timeZone:'Asia/Seoul',dateStyle:'short',timeStyle:'short'});
const seoulTime = value => value ? fmt.format(new Date(value)) : '미기록';
const options = entries => Object.entries(entries);
const state = {data:null, plan:'', tab:'day', day:'', month:'', entries:new Map(), search:'', condition:'all', sort:'due', metric:'', executionTask:''};
let editorContext;
const dialog = $('editor');
const form = $('edit-form');

// All persisted text goes into text nodes or form values.
function el(tag, value = '', css = '') {
  const node = document.createElement(tag);
  if (value !== '') node.textContent = value;
  if (css) node.className = css;
  return node;
}
function button(label, action, css = '') {
  const node = el('button',label,css);
  node.type = 'button';
  node.addEventListener('click',action);
  return node;
}
function group(css, ...children) {
  const node = el('div','',css);
  node.append(...children);
  return node;
}
function labelField(label, control) {
  const wrapper = el('label',label);
  wrapper.append(control);
  return wrapper;
}
function select(entries, value) {
  const node = el('select');
  for (const [key,label] of entries) {
    const option = el('option',label);
    option.value = key;
    node.append(option);
  }
  node.value = value;
  return node;
}
function chip(text, css = '') { return el('span',text,'chip '+css); }
function sectionHeading(text, ...actions) { return group('section-head',el('h2',text),group('actions',...actions)); }
function status(message, error = false) {
  $('status').textContent = message;
  $('status').toggleAttribute('data-error',error);
}
async function api(path, data) {
  const response = await fetch('./api/'+path, data ? {
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)
  } : {cache:'no-store'});
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || '요청을 처리할 수 없습니다.');
  return result;
}
async function load() {
  state.data = await api('state');
  if (!state.plan) state.plan = new URL(location.href).searchParams.get('plan') || '';
  if (!state.data.plans.some(plan => plan.id === state.plan)) state.plan = state.data.plans[0]?.id || '';
  if (!state.day) {
    const day = new URL(location.href).searchParams.get('date');
    if (day && /^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(Date.parse(day)) && calendarDate(day) === day) {
      state.day = day;
    }
  }
  render();
}
async function edit(data, message) {
  try {
    await api('edit',data);
    await load();
    status(message);
  } catch (error) { status(error.message,true); }
}
function remove(action,id,label) {
  if (confirm(label+' 삭제를 진행할까요?')) void edit({action,id},'삭제했습니다.');
}
function switchPlan(id) {
  Object.assign(state,{plan:id,day:'',month:'',metric:'',search:'',condition:'all',sort:'due',executionTask:''});
  const url = new URL(location.href);
  url.searchParams.set('plan',id);
  url.searchParams.delete('date');
  history.replaceState(null,'',url);
  render();
}
function currentPlan() { return state.data.plans.find(p => p.id === state.plan); }
function currentTasks() { return state.data.tasks.filter(task => task.plan_id === state.plan); }
function taskName(id) { return state.data.tasks.find(task => task.id === id)?.title || id; }

function openEditor(action, heading, fields, defaults = {}, fixed = {}) {
  $('editor-title').textContent = heading;
  $('form-error').textContent = '';
  $('fields').replaceChildren();
  editorContext = {action,fixed,fields};
  for (const [key,label,type,choices] of fields) {
    const value = defaults[key] ?? '';
    const input = type === 'select' ? select(choices,value) : el(type === 'textarea' ? 'textarea' : 'input');
    input.name = key;
    if (input.tagName === 'INPUT') input.type = type;
    input.value = value;
    input.required = !['blocker','tags','note','next_plan_id'].includes(key);
    if (type === 'number') { input.min = '0'; input.max = '1000000'; input.step = '1'; }
    const wrapper = labelField(label,input);
    wrapper.className = 'field';
    $('fields').append(wrapper);
  }
  dialog.showModal();
}
function planEditor(plan) {
  openEditor('save-plan',plan ? '계획 수정' : '새 계획',[
    ['title','계획 이름','text'],['start_date','시작일','date'],['end_date','종료일','date'],
    ['priority','우선순위','select',options(title)],['success','성공 기준','textarea'],['estimate','예상 시간(분)','number']
  ],plan || {start_date:state.data.today,end_date:state.data.today,priority:'normal'}, {id:plan?.id});
}
function taskEditor(task) {
  openEditor('save-task',task ? '할 일 수정' : '할 일 추가',[
    ['title','할 일 이름','text'],['due','마감일','date'],['priority','우선순위','select',options(title)],
    ['tags','태그(쉼표로 구분)','text'],['estimate','예상 시간(분)','number']
  ],task || {due:state.tab === 'day' ? state.day : currentPlan().end_date,priority:'normal'}, {id:task?.id,plan_id:state.plan});
}
function runEditor(run) {
  const fields = [
    ['task_id','연결할 할 일','select',currentTasks().map(task => [task.id,task.title])],
    ['started_at','시작 시각(서울)','datetime-local'],['ended_at','종료 시각(서울)','datetime-local'],
    ['blocker','막힘 사유','textarea'],['note','실행 메모','textarea']
  ];
  const defaults = run ? {...run,
    started_at:run.started_at ? seoulTime(run.started_at).replace(' ','T') : '',
    ended_at:run.ended_at ? seoulTime(run.ended_at).replace(' ','T') : ''
  } : {task_id:state.executionTask || currentTasks()[0]?.id};
  openEditor('save-run',run ? '실행 기록 수정' : '실행 기록 추가',run ? fields.slice(1) : fields,defaults,{id:run?.id});
}
form.addEventListener('submit',async event => {
  event.preventDefault();
  const {action,fixed,fields} = editorContext;
  const data = Object.fromEntries(new FormData(form));
  for (const [key,,type] of fields) {
    if (type === 'number') data[key] = Number(data[key]);
    if (type === 'datetime-local') data[key] += '+09:00';
  }
  $('save').disabled = true;
  try {
    await api('edit',{...data,...fixed,action});
    dialog.close();
    await load();
    status('서버에 저장했습니다.');
  } catch (error) {
    if (dialog.open) $('form-error').textContent = error.message;
    else status(error.message,true);
  } finally { $('save').disabled = false; }
});
for (const id of ['cancel','close-editor']) $(id).addEventListener('click',() => dialog.close());
$('add-plan').disabled = true;
$('add-plan').addEventListener('click',() => planEditor());
$('tabs').addEventListener('click',event => {
  const choice = event.target.closest('[data-tab]');
  if (choice) { state.tab = choice.dataset.tab; state.metric = ''; render(); }
});
function render() {
  const plan = currentPlan();
  state.entries = recordsByDay(currentTasks(),state.data.runs);
  if (!state.day) {
    state.day = [...state.entries.keys()].filter(date => date <= state.data.today).sort().at(-1) || state.data.today;
  }
  if (!state.month) state.month = state.day;
  $('calendar').hidden = !plan;
  if (plan) renderCalendar();
  $('add-plan').disabled = false;
  $('plans').replaceChildren(...state.data.plans.map(item => {
    const entry = button(item.title,() => switchPlan(item.id));
    entry.append(el('small',item.start_date+' ~ '+item.end_date));
    if (item.id === state.plan) entry.setAttribute('aria-current','true');
    return entry;
  }));
  $('tabs').hidden = !plan;
  for (const item of $('tabs').querySelectorAll('button')) {
    if (item.dataset.tab === state.tab) item.setAttribute('aria-current','true');
    else item.removeAttribute('aria-current');
  }
  const isDay = plan && state.tab === 'day';
  const heading = el('h1',isDay ? new Intl.DateTimeFormat('ko-KR',{
    year:'numeric',month:'long',day:'numeric',weekday:'long',timeZone:'UTC'
  }).format(new Date(state.day+'T00:00:00Z')) : plan?.title || 'Plan-Do-See 다이어리', isDay ? 'date-heading' : '');
  heading.id = 'title';
  $('hero').replaceChildren(heading);
  $('panel').replaceChildren();
  if (!plan) { $('hero').append(el('p','새 계획을 추가해 시작하세요.')); return; }
  if (isDay) {
    $('hero').replaceChildren(group('date-title',heading,group('date-navigation',
      button('이전 날',() => jumpToDate(calendarDate(state.day,-1),'.date-navigation button:first-child')),
      button('다음 날',() => jumpToDate(calendarDate(state.day,1),'.date-navigation button:last-child')))),
      el('p',plan.title,'muted'));
    renderDay($('panel'));
    return;
  }
  $('hero').append(el('p',plan.success),group('row',
    group('meta',chip(plan.start_date+' ~ '+plan.end_date),chip('우선순위 '+title[plan.priority]),chip('예상 '+minutes(plan.estimate))),
    group('actions',button('계획 수정',() => planEditor(plan)),button('계획 삭제',() => remove('delete-plan',plan.id,'계획')))));
  for (const review of state.data.reviews.filter(item => item.next_plan_id === plan.id)) {
    $('hero').append(el('p','이전 회고에서 반영 · '+review.improvement,'muted'));
  }
  const views = {plan:renderPlan,do:renderDo,see:renderSee};
  views[state.tab]($('panel'),plan);
}
function jumpToDate(day, focusSelector) {
  state.day = day;
  state.month = monthAnchor(day);
  state.tab = 'day';
  const url = new URL(location.href);
  url.searchParams.set('date',day);
  history.replaceState(null,'',url);
  render();
  if (focusSelector) document.querySelector(focusSelector)?.focus();
}
function monthAnchor(day) { return day.slice(0,7)+'-01'; }
function renderCalendar() {
  const base = monthAnchor(state.month);
  const first = new Date(base+'T00:00:00Z');
  const next = calendarDate(base,0,1);
  const monthTitle = new Intl.DateTimeFormat('ko-KR',{year:'numeric',month:'long',timeZone:'UTC'}).format(first);
  const browseMonth = direction => {
    state.month = calendarDate(base,0,direction);
    renderCalendar();
    $('calendar').querySelector(direction < 0 ? '.previous-month' : '.next-month').focus();
  };
  const previous = button('‹',() => browseMonth(-1),'icon previous-month');
  const following = button('›',() => browseMonth(1),'icon next-month');
  previous.setAttribute('aria-label','이전 달');
  following.setAttribute('aria-label','다음 달');
  const grid = group('calendar-grid',...[...'일월화수목금토'].map(day => el('span',day,'weekday')));
  for (let i=0; i<first.getUTCDay(); i++) grid.append(el('span'));
  // Use ISO calendar dates so skipped or repeated local hours cannot shift the date.
  for (let date=base; date<next; date=calendarDate(date,1)) {
    const item = button(String(Number(date.slice(-2))),() => jumpToDate(date,'.calendar-grid [aria-pressed="true"]'));
    item.setAttribute('aria-pressed',String(date===state.day));
    item.setAttribute('aria-label',date+(state.entries.has(date) ? ' 기록 있음' : ''));
    if (date===state.data.today) item.setAttribute('aria-current','date');
    if (state.entries.has(date)) item.classList.add('has-entry');
    grid.append(item);
  }
  const today = button('오늘',() => jumpToDate(state.data.today,'.calendar-today'),'calendar-today');
  $('calendar').replaceChildren(group('calendar-head',previous,el('h2',monthTitle),following),grid,
    group('calendar-foot',today,el('span','기록 있는 날짜에 점 표시')));
}
function renderDay(panel) {
  const {tasks = [],runs = []} = state.entries.get(state.day) || {};
  const addRun = button('실행 기록 추가',() => runEditor(),'primary');
  addRun.disabled = !currentTasks().length;
  panel.append(
    group('daily-section',sectionHeading('할 일 · '+tasks.length+'건',button('할 일 추가',() => taskEditor())),
      group('records',...(tasks.length ? tasks.map(task => taskCard(task)) : [el('p','이 날 마감인 할 일이 없습니다.','empty')]))),
    group('daily-section',sectionHeading('실행 기록 · '+runs.length+'건',addRun),
      group('records',...(runs.length ? runs.map(run => runCard(run,true)) : [el('p','이 날의 실행 기록이 없습니다.','empty')])))
  );
}

function taskCard(task, interactive = true) {
  const late = !task.done && task.due < state.data.today;
  const body = group('',el('h3',task.title),group('meta',
    chip(task.done ? '완료' : late ? '지연' : '진행 중',task.done ? 'done' : late ? 'late' : ''),
    chip(task.due),chip(title[task.priority]),chip(minutes(task.estimate)),...(task.tags ? [chip(task.tags)] : [])));
  const actions = group('actions');
  if (interactive) {
    const key = crypto.randomUUID();
    actions.append(
      button(task.done ? '완료 취소' : '완료',() => edit({
        action:task.done ? 'undo-task' : 'complete-task',id:task.id,request_key:key
      },task.done ? '진행 중으로 되돌렸습니다.' : '완료 처리했습니다.')),
      button('수정',() => taskEditor(task)),button('삭제',() => remove('delete-task',task.id,'할 일'))
    );
  } else {
    actions.append(button('실행 기록 보기',() => {state.executionTask = task.id; state.tab = 'do'; render();}));
  }
  return group('card row',body,actions);
}
function renderPlan(panel,plan) {
  const filter = select(options({all:'전체',open:'진행 중',done:'완료',late:'지연'}),state.condition);
  const sort = select(options({due:'마감일 빠른 순',priority:'우선순위 높은 순',title:'이름 가나다순',estimate:'예상 시간 짧은 순'}),state.sort);
  const search = el('input'); search.type = 'search'; search.value = state.search; search.placeholder = '할 일 이름이나 태그';
  const records = group('records');
  function apply() {
    Object.assign(state,{search:search.value,condition:filter.value,sort:sort.value});
    const filtered = selectTasks(currentTasks(),state.search,state.condition,state.sort,state.data.today);
    records.replaceChildren(...filtered.map(task => taskCard(task)));
    if (!filtered.length) records.append(el('p','조건에 맞는 할 일이 없습니다.','empty'));
  }
  search.addEventListener('input',apply); filter.addEventListener('change',apply); sort.addEventListener('change',apply);
  panel.append(sectionHeading('할 일 '+currentTasks().length,button('할 일 추가',() => taskEditor(),'primary')),
    group('filters',labelField('검색',search),labelField('상태',filter),labelField('정렬 기준',sort)),records);
  apply();
  const history = state.data.plan_versions.filter(version => version.plan_id === plan.id).slice().reverse();
  const details = el('details');
  details.append(el('summary','계획 수정 이력 ('+history.length+'건)'));
  for (const [index,version] of history.entries()) {
    const previous = JSON.parse(version.snapshot);
    details.append(group('card',el('h3',index===0 ? '최초 계획 · '+previous.title : previous.title),
      el('p',previous.start_date+' ~ '+previous.end_date+' · '+title[previous.priority]+' · 예상 '+minutes(previous.estimate)),
      el('p',previous.success),el('p','변경 시각 '+seoulTime(version.saved_at),'muted')));
  }
  if (!history.length) details.append(el('p','계획을 수정하면 기존 내용이 여기에 남습니다.','empty'));
  panel.append(details);
}
function runCard(run, interactive = false) {
  const body = group('',el('h3',taskName(run.task_id)),
    el('p','시작 '+seoulTime(run.started_at)+' · 종료 '+seoulTime(run.ended_at)+' · 소요 '+minutes(run.minutes),'muted'));
  if (!run.started_at && run.source) body.append(el('p','종료 칸에 확인 가능한 커밋 시각을 표시했습니다.','muted'));
  if (run.note) body.append(el('p',run.note));
  if (run.blocker) body.append(el('p','막힘 · '+run.blocker));
  if (run.source.startsWith('https://github.com/')) {
    const link = el('a','근거 커밋'); link.href = run.source; body.append(link);
  }
  const actions = interactive ? group('actions',button('수정',() => runEditor(run)),
    button('삭제',() => remove('delete-run',run.id,'실행 기록'))) : group('actions');
  return group('card row',body,actions);
}
function renderDo(panel) {
  const tasks = currentTasks();
  const add = button('실행 기록 추가',() => runEditor(),'primary');
  add.disabled = !tasks.length;
  const taskFilter = select([['','전체 할 일'],...tasks.map(task => [task.id,task.title])],state.executionTask);
  const list = group('records');
  function apply() {
    state.executionTask = taskFilter.value;
    const ids = new Set(tasks.filter(task => !state.executionTask || task.id === state.executionTask).map(task => task.id));
    const records = state.data.runs.filter(run => ids.has(run.task_id));
    list.replaceChildren(...records.map(run => runCard(run,true)));
    if (!records.length) list.append(el('p','저장된 실행 기록이 없습니다.','empty'));
    const count = state.data.completions.filter(item => ids.has(item.task_id)).length;
    list.prepend(el('p','완료 처리 이력 '+count+'건','muted'));
  }
  taskFilter.addEventListener('change',apply);
  panel.append(sectionHeading('실행 기록',add),group('filters',labelField('연결된 할 일',taskFilter)),list);
  apply();
}
function renderSee(panel,plan) {
  const tasks = currentTasks();
  const metrics = summarize(tasks,state.data.runs,state.data.today);
  const labels = {planned:'계획한 할 일',done:'완료',late:'지연',blocked:'막힘',expected:'예상 시간',actual:'실제 시간',difference:'시간 차이(실제−예상)'};
  const detail = group('records');
  detail.id = 'metric-detail';
  detail.tabIndex = -1;
  const tiles = Object.entries(metrics).map(([name,metric]) => {
    const unit = ['expected','actual','difference'].includes(name) ? '분' : '건';
    const tile = button('',() => {
      state.metric = name;
      showEvidence();
      detail.focus();
      detail.scrollIntoView({block:'nearest'});
    },'metric');
    tile.append(el('strong',metric.value+unit),el('span',labels[name]));
    return tile;
  });
  function showEvidence() {
    const metric = metrics[state.metric];
    Object.keys(metrics).forEach((name,index) => tiles[index].setAttribute('aria-pressed',String(name===state.metric)));
    if (!metric) { detail.replaceChildren(); return; }
    const cards = [...(metric.tasks || []).map(task => taskCard(task,false)),...(metric.runs || []).map(run => runCard(run))];
    detail.replaceChildren(el('h3',labels[state.metric]+' 근거 기록'),...(cards.length ? cards : [el('p','해당하는 기록이 없습니다.','empty')]));
  }
  const review = state.data.reviews.find(item => item.plan_id === plan.id);
  const next = state.data.plans.find(item => item.id === review?.next_plan_id);
  const reviewButton = button(review ? '회고 수정' : '회고 작성',() => openEditor('save-review','회고와 다음 계획',[
    ['improvement','다음 계획에 반영할 개선점','textarea'],
    ['next_plan_id','연결할 다음 계획','select',[['','연결할 계획 선택'],...state.data.plans.filter(item => item.id!==plan.id).map(item => [item.id,item.title])]]
  ],{improvement:review?.improvement,next_plan_id:review?.next_plan_id ?? ''},{plan_id:plan.id}));
  panel.append(sectionHeading('계획 기간 회고',reviewButton),group('metrics',...tiles),
    el('p','시간 합계는 기록된 값 기준입니다. 미기록 값은 합계에 더하지 않습니다.','muted'),detail,
    group('card improvement',el('h3','다음 계획에 반영할 점'),el('p',review?.improvement || '아직 작성한 회고가 없습니다.'),
      ...(next ? [button('다음 계획 · '+next.title,() => {state.tab='plan';switchPlan(next.id);})] : [])));
  showEvidence();
}
load().then(() => status('')).catch(() => {
  status('서버에서 다이어리를 불러오지 못했습니다. 새로고침 후 다시 시도하세요.',true);
});

