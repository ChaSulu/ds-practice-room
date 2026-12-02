'use strict';
const $=selector=>document.querySelector(selector);
const tabs={progress:'进度与成绩',rank:'班级排名',students:'班级名单',notes:'公告',traffic:'访问情况',settings:'设置'};
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const when=ms=>ms?new Date(ms).toLocaleString('zh-CN',{hour12:false}):'—';
const score=x=>Number(x.toFixed(2));
let course='oop',tab='progress',state,drawId=0,edit,rankKey='',studentQuery='';
const qs=()=>'?course='+encodeURIComponent(course);
async function api(name,body) {
  const res=await fetch('https://chasulu.w7s.cloud/ds-class-scores/dual/api/teacher/'+name,body===undefined?{cache:'no-store'}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  const value=await res.json();
  if(!res.ok)throw Object.assign(new Error(value.error||'请求失败。'),{status:res.status});
  return value;
}
function notice(e){$('#notice').textContent=e?.message||String(e||'');}
function login(){
  $('#login').hidden=false;$('#app').hidden=$('#logout').hidden=true;
  $('#login-help').textContent='请输入原数据结构管理后台的管理员口令。';
}
function modal(title,html,onSave,label='保存'){
  edit=onSave;$('#dialog-title').textContent=title;$('#dialog-body').innerHTML=html;
  $('#dialog-error').textContent='';$('#save').hidden=!onSave;$('#save').textContent=label;
  $('#dialog').showModal();
}
function table(head,body){return body.length?'<div class="scroll"><table><thead><tr>'+head.map(h=>'<th>'+h+'</th>').join('')+'</tr></thead><tbody>'+body.map(c=>'<tr>'+c.map(v=>'<td>'+v+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>':'<p class="empty">暂无记录</p>';}
function button(action,label,index){return '<button type="button" data-act="'+action+'"'+(index===undefined?'':' data-index="'+index+'"')+'>'+label+'</button>';}
const actionHead=(label,buttons='')=>'<div class="sectionhead"><h2>'+label+'</h2><div class="actions">'+buttons+'</div></div>';
const metrics=items=>'<div class="metrics">'+items.map(([name,n])=>'<div><small>'+name+'</small><b>'+esc(n)+'</b></div>').join('')+'</div>';
function managedBtn(){return course==='oop'?button('managed','题库、组卷与批阅'):'';}
function status(a){return !a.submitted?'进行中':a.pending?'已交 · '+a.pending+' 题待评':'已评分';}
function progress(){
  const all=state.attempts,done=all.filter(a=>a.submitted),graded=done.filter(a=>!a.pending);
  const counts=[0,0,0,0];for(const a of graded){const pct=a.maxScore?a.score/a.maxScore:0;counts[pct>=.9?3:pct>=.75?2:pct>=.6?1:0]++;}
  return '<div class="card">'+metrics([['进行中',all.length-done.length],['已交卷',done.length],['待评答卷',done.length-graded.length],['已评分',graded.length]])+'</div><div class="card">'+actionHead('学生答题情况',managedBtn()+button('refresh','刷新'))+
    table(['学号','姓名 / 昵称','试卷','已答','状态','得分','更新',''],all.map((a,i)=>[esc(a.student),esc((a.realName||'')+' / '+a.name),esc(a.label),a.answered+' / '+a.total,status(a),a.submitted?score(a.score)+' / '+a.maxScore:'—',when(a.updated),button('detail','查看',i)]))+'</div>'+
    '<div class="card">'+actionHead('已评分答卷分布')+metrics([['低于60%',counts[0]],['60%至75%',counts[1]],['75%至90%',counts[2]],['90%及以上',counts[3]]])+'</div>';
}
function details(a) {
  let html='<p>'+esc(a.label)+' · '+esc(a.name)+' · '+status(a)+'</p><p>开始 '+when(a.started)+'<br>交卷 '+when(a.submitted)+'</p>';
  const d=a.detail;
  if(Array.isArray(d)&&d.length&&d.every(row=>row && typeof row==='object' && 'total' in row)){
    html+=table(['题型','已答 / 总题','正确','部分正确','错误','未答'],d.map(row=>[esc(row.label),esc(row.answered)+' / '+esc(row.total),a.submitted?esc(row.correct):'—',a.submitted?esc(row.partial):'—',a.submitted?esc(row.wrong):'—',esc(row.total-row.answered)]));
  }else if(Array.isArray(d)&&d.length){
    const labels={correct:'正确',wrong:'错误',partial:'部分正确',pending:'待评',unanswered:'未答',answered:'已答',blank:'未答',full:'正确',empty:'未答'};
    html+=table(['题目','作答情况','得分'],d.map((v,i)=>typeof v==='object'&&v!==null?[esc(v.label??v.title??v.id??(i+1)),esc(labels[v.status]??v.status??(v.answered?'已答':'未答')),esc(v.score??'—')]:[String(i+1),esc(labels[v]??v),'—']));
  }else if(d && typeof d==='object' && Object.keys(d).length){
    const labels={correct:'正确',wrong:'错误',partial:'部分正确',pending:'待评',unanswered:'未答',answered:'已答',blank:'未答',full:'正确',empty:'未答'};
    html+=table(['状态','数量'],Object.entries(d).map(([k,v])=>[esc(labels[k]||k),esc(v)]));
  }else html+='<p>本次已答 '+a.answered+' / '+a.total+' 题。</p>';
  modal('答题明细',html);
}
function students(){
  return '<div class="card">'+actionHead('班级名单',button('add','批量添加 / 修改实名'))+
    '<p class="muted">两个科目共用名单。停用会结束该学号的登录资格。</p><div class="actions"><label>查找 <input id="student-query" value="'+esc(studentQuery)+'" placeholder="学号、姓名或昵称"></label>'+button('enable','启用')+button('disable','停用')+button('delete','删除')+'</div><div id="roster"></div></div>';
}
function roster(){
  if(!$('#roster'))return;
  const items=state.students.filter(s=>[s.student,s.realName,s.name].join(' ').includes(studentQuery));
  $('#roster').innerHTML=table(['<input id="check-all" type="checkbox" aria-label="全选当前名单">','学号','真实姓名','显示昵称','状态',''],items.map(s=>['<input type="checkbox" name="who" value="'+esc(s.student)+'" aria-label="选择 '+esc(s.student)+'">',esc(s.student),esc(s.realName),esc(s.name),s.enabled?'已启用':'已停用','<button data-act="profile" data-student="'+esc(s.student)+'">编辑</button>']));
}
function notes(){
  return '<div class="card">'+actionHead('班级公告',button('new-note','新增公告'))+state.notices.map((n,i)=>'<article class="announcement"><b>'+esc(n.title)+'</b> · '+(n.published?'已发布':'草稿')+' · '+(n.course==='all'?'两门科目':'本科目')+'<p class="body">'+esc(n.body)+'</p><div class="actions">'+button('edit-note','编辑',i)+button('toggle-note',n.published?'撤下':'发布',i)+'</div></article>').join('')+(state.notices.length?'':'<p class="empty">还没有公告。</p>')+'</div>';
}
function noteForm(n={}){
  modal(n.id?'编辑公告':'新增公告','<label>范围<select name="scope"><option value="'+course+'">本科目</option><option value="all" '+(n.course==='all'?'selected':'')+'>两门科目</option></select></label><label>标题<input name="title" required maxlength="120" value="'+esc(n.title)+'"></label><label>正文<textarea rows="6" name="body" required maxlength="8000">'+esc(n.body)+'</textarea></label><label class="check"><input name="published" type="checkbox" '+(n.published?'checked':'')+'>发布给学生</label>',f=>api('notice',{id:n.id,course:f.get('scope'),title:f.get('title'),body:f.get('body'),published:f.has('published')}));
}
function traffic(){
  const s=state.traffic;
  return '<div class="card">'+actionHead('本科目访问情况',button('refresh','刷新'))+metrics([['累计浏览',s.views],['访问设备',s.visitors],['在线学生',s.studentsOnline],['在线访客设备',s.guestsOnline]])+
    '<p class="muted">在线统计最近五分钟有活动的学生或匿名设备。</p></div><div class="card">'+actionHead('最近访问记录')+
    '<p class="muted">按最近活动时间排列，最多显示 100 台设备。每行显示该设备最近一次访问时的身份。</p>'+
    table(['最近活动','学号','姓名 / 昵称','首次访问','累计浏览','状态'],s.recent.map(v=>[when(v.last),esc(v.student||'—'),v.student?esc([v.realName,v.name].filter(Boolean).join(' / ')):'匿名访客',when(v.first),v.hits,v.online?'在线':'已离开']))+'</div>';
}
function settings(){
  const cfg=state.config;
  return '<div class="card">'+actionHead('本科目入场文案')+'<form id="cfg" class="sectform"><label>登录标题<input name="loginTitle" required maxlength="80" value="'+esc(cfg.loginTitle)+'"></label><label>登录说明<textarea name="loginText" rows="2" maxlength="500">'+esc(cfg.loginText)+'</textarea></label><label>按钮文字<input name="loginButton" required maxlength="30" value="'+esc(cfg.loginButton)+'"></label><button class="primary">保存文案</button></form></div>';
}
async function rank(seq){
  const groups=new Map();
  for(const a of state.attempts)groups.set(JSON.stringify([a.paper,a.mode]),a.label+' · '+({exam:'全真模拟',practice:'自由练习',bank:'题库抽练'}[a.mode]||a.mode));
  if(!groups.has(rankKey))rankKey=groups.keys().next().value||'';
  let html='<div class="card">'+actionHead('本科目成绩排名',button('refresh','刷新'));
  if(!rankKey)return html+'<p class="empty">暂无试卷记录</p></div>';
  const [paper,mode]=JSON.parse(rankKey);
  const r=await api('rank'+qs()+'&paper='+encodeURIComponent(paper)+'&mode='+encodeURIComponent(mode));
  if(seq!==drawId)return '';
  html+='<p><label>试卷 <select id="rank-filter">'+[...groups].map(([key,title])=>'<option value="'+esc(key)+'" '+(key===rankKey?'selected':'')+'>'+esc(title)+'</option>').join('')+'</select></label></p>';
  return html+table(['名次','昵称','学号尾号','最高分'],r.rows.map(a=>[a.rank,esc(a.name),esc(a.studentTail),score(a.score)+' / '+a.maxScore]))+(r.pending.length?'<p>待评 '+r.pending.length+' 人</p>':'')+'</div>';
}
async function refresh(){
  const seq=++drawId;
  let value;
  try{value=await api('state'+qs());}catch(e){if(e.status===401){login();return;}throw e;}
  if(seq!==drawId)return;
  state=value;$('#login').hidden=true;$('#app').hidden=$('#logout').hidden=false;
  $('#tabs').innerHTML=Object.entries(tabs).map(([key,title])=>'<button data-tab="'+key+'" aria-current="'+(key===tab?'page':'false')+'">'+title+'</button>').join('');
  const html=tab==='rank'?await rank(seq):({progress,students,notes,traffic,settings})[tab]();
  if(seq!==drawId)return;
  $('#view').innerHTML=html;
  if(tab==='students')roster();
}
$('#login-form').onsubmit=async e=>{e.preventDefault();const f=new FormData(e.target);try{await api('login',{password:f.get('password'),remember:f.has('remember')});notice('');e.target.reset();await refresh();}catch(err){notice(err);}};
$('#logout').onclick=async()=>{try{await api('logout',{});notice('');login();}catch(e){notice(e);}};
$('#course').onchange=e=>{course=e.target.value;rankKey='';notice('');refresh().catch(notice);};
$('#view').oninput=e=>{if(e.target.id==='student-query'){studentQuery=e.target.value;roster();}};
$('#view').onchange=e=>{if(e.target.id==='check-all')document.querySelectorAll('[name=who]').forEach(b=>b.checked=e.target.checked);if(e.target.id==='rank-filter'){rankKey=e.target.value;refresh().catch(notice);}};
$('#view').onsubmit=async e=>{if(e.target.id==='cfg'){e.preventDefault();try{await api('config',{course,...Object.fromEntries(new FormData(e.target))});await refresh();notice('登录文案已保存。');}catch(error){notice(error);}}};
$('#cancel').onclick=()=>$('#dialog').close();
$('#dialog-form').onsubmit=async e=>{e.preventDefault();try{if(edit)await edit(new FormData(e.target));$('#dialog').close();await refresh();}catch(error){$('#dialog-error').textContent=error.message;}};
document.onclick=async e=>{
  const b=e.target.closest('[data-act],[data-tab]');if(!b)return;
  notice('');
  try{
    if(b.dataset.tab){tab=b.dataset.tab;await refresh();return;}
    const op=b.dataset.act,i=Number(b.dataset.index);
    if(op==='refresh'){await refresh();return;}
    if(op==='managed'){location.assign((await api('workbench',{})).url);return;}
    if(op==='detail'){details(state.attempts[i]);return;}
    if(op==='new-note'||op==='edit-note'){noteForm(op==='new-note'?{}:state.notices[i]);return;}
    if(op==='toggle-note'){const n=state.notices[i];await api('notice',{...n,published:!n.published});await refresh();return;}
    if(op==='profile'){
      const s=state.students.find(item=>item.student===b.dataset.student);
      modal('编辑学生资料','<p>学号 '+esc(s.student)+'</p><label>真实姓名<input name="realName" maxlength="60" value="'+esc(s.realName)+'"></label><label>显示昵称<input name="name" required maxlength="40" value="'+esc(s.name||'同学'+s.student.slice(-4))+'"></label>',f=>api('students',{action:'profile',student:s.student,realName:f.get('realName'),name:f.get('name')}));
      return;
    }
    if(op==='add'){
      modal('批量添加或修改名单','<label>每行一个学号，可在学号后加空格或逗号和真实姓名<textarea name="items" rows="8" required placeholder="000002 练习同学"></textarea></label>',f=>{
        const items=f.get('items').split(/\r?\n/).map(s=>s.trim()).filter(Boolean).map(line=>{const [student,...name]=line.split(/[\t ,，]+/);return {student,realName:name.join(' ')};});
        return api('students',{action:'upsert',students:items});
      });return;
    }
    if(['enable','disable','delete'].includes(op)){
      const students=[...document.querySelectorAll('[name=who]:checked')].map(b=>b.value);if(!students.length){notice('请先选择学号。');return;}
      const label={enable:'启用',disable:'停用',delete:'删除'}[op];
      modal(label+' '+students.length+' 个学号',op==='delete'?'<p>将同时删除这些学号在双科预览中的班级成绩。确认删除？</p>':'<p>确认'+label+'所选学号？</p>',()=>api('students',{action:op,students}),label);
    }
  }catch(error){notice(error);}
};
refresh().catch(notice);
setInterval(()=>{if(document.visibilityState==='visible'&&!$('#app').hidden&&!$('#dialog').open&&['progress','traffic','rank'].includes(tab))refresh().catch(notice);},15000);
