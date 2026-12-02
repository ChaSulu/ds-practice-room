'use strict';
const $=s=>document.querySelector(s);
const sections=['单选题','填空题','判断题','简答题','编程题'];
const escapeHTML=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const elTime=v=>v?new Date(v).toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}):'';
const number=v=>Math.round(v*100)/100;
const point=v=>number(v)+' 分';
const actions=(name,label,id='',cls='link')=>'<button type="button" class="'+cls+'" data-act="'+name+'" data-id="'+escapeHTML(id)+'">'+label+'</button>';
const opt=(value,label)=>'<option value="'+escapeHTML(value)+'">'+escapeHTML(label)+'</option>';
const pill=(label,color='')=>'<span class="pill '+color+'">'+label+'</span>';
const fields=$('#fields'),panel=$('#panel');
const tabs={exams:['试卷管理','安排考试时间，选题组卷并发布。'],bank:['题库管理','维护题干、选项、标准答案和分值。'],records:['答卷与成绩','查看考试进度，批阅主观题并导出成绩。']};
let tab=new URLSearchParams(location.search).get('tab')||'exams';
if(!Object.hasOwn(tabs,tab))tab='exams';
let db,dialogSave,saveBusy=false,loadVersion=0;
const filter={search:'',section:'',exam:'',status:'',archived:false};
const exam=id=>db.exams.find(x=>x.id===id);
const question=id=>db.questions.find(x=>String(x.id)===String(id));
function notify(text,error=false){
    const el=$('#notice');el.textContent=text;el.hidden=!text;el.classList.toggle('error',error);
}
async function api(path,data){
    const res=await fetch('https://chasulu.w7s.cloud/ds-class-scores/dual/api/admin/'+path,data===undefined?{cache:'no-store'}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
    const result=await res.json();
    if(!res.ok){const error=Error(result.error||'后台请求失败。');error.status=res.status;throw error;}
    return result;
}
function dialog(title,body,saveLabel='',onSave=null){
    $('#panel-title').textContent=title;fields.innerHTML=body;fields.scrollTop=0;
    $('#form-error').hidden=true;dialogSave=onSave;
    $('#panel-foot').innerHTML=actions('close',onSave?'取消':'关闭','','')+
        (onSave?'<button class="primary" type="submit">'+saveLabel+'</button>':'');
    if(!panel.open)panel.showModal();
}
function feedback(error){
    const el=panel.open?$('#form-error'):$('#notice');el.textContent=error.message||'连接不到管理后台。';el.hidden=false;
    if(!panel.open)el.classList.add('error');
}
function examStatus(e){
    if(!e.published)return pill('草稿');
    if(e.closes && e.closes<=Date.now())return pill('已截止');
    if(e.paused)return pill('暂停入场','amber');
    if(e.opens && e.opens>Date.now())return pill('待开考','amber');
    return pill('已开放','green');
}
function recordStatus(a){
    if(a.submitted)return a.score.pending?pill('待批阅','amber'):pill('已评分','green');
    return a.started?pill('答题中','green'):pill('已登记');
}
function totals(){
    const waiting=db.attempts.filter(a=>a.score?.pending>0).length, active=db.questions.filter(q=>!q.archived).length;
    const groups={exams:[['全部试卷',db.exams.length],['已发布',db.exams.filter(e=>e.published).length],['草稿',db.exams.filter(e=>!e.published).length]],
        bank:[['在用试题',active],['客观题',db.questions.filter(q=>!q.archived&&q.section<3).length],['主观题',db.questions.filter(q=>!q.archived&&q.section>=3).length]],
        records:[['已交卷',db.attempts.filter(a=>a.submitted).length],['待批答卷',waiting],['已评分',db.attempts.filter(a=>a.score&&a.score.pending===0).length]]};
    $('#stats').innerHTML=groups[tab].map(([k,v])=>'<div class="stat"><span>'+k+'</span><b>'+v+'</b></div>').join('');
}
function controls(){
    if(tab==='exams')return '<h2>试卷列表</h2>'+actions('refresh','刷新','','');
    if(tab==='bank')return '<h2>试题列表</h2><div class="filters"><input id="search" aria-label="搜索题干" placeholder="搜索题干" value="'+escapeHTML(filter.search)+'"><select id="section" aria-label="筛选题型">'+opt('','全部题型')+sections.map((s,i)=>opt(i,s)).join('')+'</select><label><input id="archived" type="checkbox" '+(filter.archived?'checked':'')+'> 含归档</label></div>';
    return '<h2>答卷列表</h2><div class="filters"><select id="exam-filter" aria-label="按试卷筛选">'+opt('','全部试卷')+db.exams.map(e=>opt(e.id,e.title)).join('')+
        '</select><select id="status-filter" aria-label="按答卷状态筛选">'+opt('','全部状态')+opt('pending','待批阅')+opt('done','已评分')+
        opt('working','答题中')+'</select>'+actions('import','导入离线答卷','','')+actions('refresh','刷新','','')+'</div>';
}
function examRows(){
    return db.exams.map(e=>{
        const limit=e.published?e.maximum:e.ids.reduce((s,id)=>s+(question(id)?.points||0),0);
        const name=e.published?'snapshot':'edit-exam';
        const url='https://chasulu.w7s.cloud/ds-class-scores/dual/exam/'+e.id;
        const buttons=e.published?'<a class="button" target="_blank" rel="noopener" href="'+url+'">考生入口</a>'+actions('copy-link','复制入口',e.id)+
            (!e.closes||e.closes>Date.now()?actions('admission',e.paused?'恢复入场':'暂停入场',e.id):''):
            actions('edit-exam','编辑',e.id)+actions('publish','发布',e.id)+actions('discard','删除草稿',e.id);
        const count=db.attempts.filter(a=>a.exam===e.id&&a.submitted).length;
        return '<tr><td>'+actions(name,escapeHTML(e.title),e.id,'text-link')+'<p><small>'+e.ids.length+' 题　·　'+point(limit)+'　·　'+e.minutes+' 分钟</small></p></td><td>'+examStatus(e)+
            '</td><td>'+(e.opens?elTime(e.opens):'随时开始')+'<p><small>'+(e.closes?'至 '+elTime(e.closes):'不限截止日期')+'</small></p></td><td>'+count+'</td><td><div class="table-actions">'+buttons+actions('clone','复制组卷',e.id)+'</div></td></tr>';
    }).join('');
}
function bankRows(){
    return db.questions.filter(q=>(filter.archived||!q.archived) && (filter.section===''||String(q.section)===filter.section) && q.prompt.toLowerCase().includes(filter.search.trim().toLowerCase())).map(q=>
        '<tr><td>'+q.id+'</td><td>'+sections[q.section]+'</td><td><span class="truncate" title="'+escapeHTML(q.prompt)+'">'+escapeHTML(q.prompt.split('\n')[0])+'</span>'+
        (q.archived?pill('已归档'):'')+'</td><td>'+number(q.points)+'</td><td><div class="table-actions">'+(q.archived?actions('see-question','查看',q.id):actions('edit-question','编辑',q.id)+actions('archive','归档',q.id))+'</div></td></tr>').join('');
}
function recordRows(){
    return db.attempts.filter(a=>(!filter.exam||a.exam===filter.exam)&&(!filter.status||({working:!a.submitted&&a.started,pending:a.score?.pending>0,done:a.score&&a.score.pending===0})[filter.status])).map(a=>
        '<tr><td><b>'+escapeHTML(a.name)+'</b><p><small>'+escapeHTML(a.student)+'</small></p></td><td>'+escapeHTML(a.title)+(a.offline?'<p><small>离线导入</small></p>':'')+'</td><td>'+recordStatus(a)+'</td><td>'+
        (a.score?(a.score.total===null?point(a.score.auto+a.score.manual)+'（已评）':number(a.score.total)+' / '+number(a.score.maximum)):'—')+'</td><td>'+elTime(a.submitted||a.started||a.created)+
        '</td><td>'+actions('review',a.submitted?'批阅答卷':'查看进度',a.id)+'</td></tr>').join('');
}
function rows(){
    const html=({exams:examRows,bank:bankRows,records:recordRows})[tab]();
    $('#rows').innerHTML=html;
    $('#empty').hidden=Boolean(html);
}
function draw(){
    if(!db)return;
    $('#stop').hidden=true;
    document.body.dataset.view=tab;
    for(const b of document.querySelectorAll('[data-tab]'))b.setAttribute('aria-current',b.dataset.tab===tab?'page':'false');
    $('#heading').textContent=tabs[tab][0];$('#subhead').textContent=tabs[tab][1];
    $('#primary-action').innerHTML=tab==='exams'?actions('new-exam','＋ 新建试卷','','primary'):tab==='bank'?actions('new-question','＋ 新建试题','','primary'):
        '<a class="button primary" href="https://chasulu.w7s.cloud/ds-class-scores/dual/api/admin/export" download="模拟考成绩.csv">导出成绩 CSV</a>';
    totals();
    const heads={exams:['试卷','状态','考试时间','已交卷','操作'],bank:['编号','题型','题干','分值','操作'],records:['考生','试卷','状态','成绩','最近时间','操作']};
    $('#content').innerHTML='<div class="sheet"><div class="panel-tools">'+controls()+'</div><div class="scroll"><table><thead><tr>'+heads[tab].map(s=>'<th>'+s+'</th>').join('')+
        '</tr></thead><tbody id="rows"></tbody></table></div><div id="empty" class="empty">'+(tab==='records'?'暂无符合条件的答卷。考生从已发布试卷的入口登记后，会出现在这里。':'暂无符合条件的记录。')+'</div></div>';
    if(tab==='bank')$('#section').value=filter.section;
    if(tab==='records'){$('#exam-filter').value=filter.exam;$('#status-filter').value=filter.status;}
    rows();
}
async function refresh(){
    const version=++loadVersion, data=await api('state');
    if(version===loadVersion){db=data;draw();}
}
function formatAnswer(q,a){
    if(a===null || a===undefined)return '未作答';
    if(q.section===0||q.section===2)return String.fromCharCode(65+a)+'　'+q.options[a];
    if(q.section===1)return a.map((v,i)=>'第 '+(i+1)+' 空　'+(Array.isArray(v)?v.join(' 或 '):v||'未作答')).join('\n');
    return a||'未作答';
}
function reference(q){
    return '<details class="ref"><summary>参考答案与解析</summary><pre class="answer">'+escapeHTML(formatAnswer(q,q.answer))+'</pre><p>'+escapeHTML(q.explanation)+'</p></details>';
}
function editQuestion(id){
    const q=id?question(id):{section:0,points:1,prompt:'',options:['','','',''],answer:0,explanation:''};
    const initial=q.section;
    dialog(id?'编辑试题':'新建试题','<div class="two"><label class="field">题型<select id="q-group">'+sections.map((v,i)=>opt(i,v)).join('')+
        '</select></label><label class="field">分值<input id="q-points" type="number" min="0.1" max="1000" step="any" required value="'+q.points+'"></label></div>'+
        '<label class="field">题干<textarea id="q-prompt" rows="4" required>'+escapeHTML(q.prompt)+'</textarea></label><div id="q-answer"></div>'+
        '<label class="field">解析<textarea id="q-explain" rows="2">'+escapeHTML(q.explanation)+'</textarea></label>','保存试题',async()=>{
            const section=Number($('#q-group').value);
            const body={section,points:$('#q-points').valueAsNumber,prompt:$('#q-prompt').value,explanation:$('#q-explain').value,version:q.version};
            if(section===0||section===2){
                body.options=section===2?['对','错']:$('#q-options').value.split('\n').map(x=>x.trim());
                body.answer=Number($('#q-correct').value);
            }else if(section===1){
                body.answer=$('#q-key').value.split('\n').map(s=>s.split(' || ').map(x=>x.trim()));
            }else body.answer=$('#q-key').value;
            await api(id?'questions/'+id:'questions',body);
        });
    $('#q-group').value=q.section;
    function answerFields(){
        const group=Number($('#q-group').value), same=group===initial;
        const holder=$('#q-answer');
        if(group===0||group===2){
            const options=group===2?(same?q.options:['对','错']):same?q.options:['','','',''];
            holder.innerHTML=(group===0?'<label class="field">选项（每行一个）<textarea id="q-options" rows="4" required>'+escapeHTML(options.join('\n'))+'</textarea></label>':'')+
                '<label class="field">正确选项<select id="q-correct" required></select></label>';
            function update(selected){
                const items=group===2?options:$('#q-options').value.split('\n');
                $('#q-correct').innerHTML=items.map((s,i)=>opt(i,String.fromCharCode(65+i)+'　'+s.slice(0,70))).join('');
                $('#q-correct').value=String(Math.min(selected,items.length-1));
            }
            update(same?q.answer:0);
            if(group===0)$('#q-options').oninput=()=>update(Number($('#q-correct').value));
        }else{
            const value=!same?'':group===1?q.answer.map(v=>v.join(' || ')).join('\n'):q.answer;
            holder.innerHTML='<label class="field">参考答案<textarea id="q-key" rows="5" required>'+escapeHTML(value)+'</textarea>'+
                (group===1?'<small>每行代表一空。同一空的多种答案用「 || 」分开，两侧各留一个空格。</small>':'')+'</label>';
        }
    }
    $('#q-group').onchange=answerFields;answerFields();
}
function localInput(ms){
    if(!ms)return '';
    const d=new Date(ms);
    return new Date(ms-d.getTimezoneOffset()*60000).toISOString().slice(0,16);
}
function editExam(id,clone=false){
    const src=id?exam(id):{title:'',minutes:120,ids:[],opens:null,closes:null};
    const selected=new Set(src.ids.filter(i=>!question(i)?.archived));
    const available=db.questions.filter(q=>!q.archived);
    const checks=available.map(q=>'<label class="choice-row"><input type="checkbox" name="qid" value="'+q.id+'" '+(selected.has(q.id)?'checked':'')+'><span><small>'+
        sections[q.section]+' · '+point(q.points)+'</small>'+escapeHTML(q.prompt.split('\n')[0])+'</span></label>').join('');
    dialog(clone?'复制组卷':id?'编辑试卷':'新建试卷','<label class="field">试卷名称<input id="e-title" required maxlength="120" value="'+escapeHTML(src.title+(clone?'（副本）':''))+'"></label>'+
        '<div class="three"><label class="field">时长（分钟）<input id="e-duration" type="number" min="1" max="1440" required value="'+src.minutes+'"></label>'+
        '<label class="field">开放时间（选填）<input id="e-opens" type="datetime-local" value="'+localInput(clone?null:src.opens)+'"></label>'+
        '<label class="field">截止时间（选填）<input id="e-closes" type="datetime-local" value="'+localInput(clone?null:src.closes)+'"></label></div>'+
        '<div class="row split"><b class="field-title">选择试题</b><div class="row">'+actions('select-all','全选')+actions('select-none','清空')+'</div></div>'+
        (clone?'<small>副本使用题库中的当前版本，已归档试题会跳过。</small>':'')+'<div class="chooser">'+(checks||'<p class="empty">请先在题库中新建试题。</p>')+'</div><p id="selection" class="muted"></p>','保存草稿',async()=>{
            const ids=Array.from(fields.querySelectorAll('[name=qid]:checked'),x=>Number(x.value));
            const datetime=sel=>$(sel).value?new Date($(sel).value).getTime():null;
            await api(id&&!clone?'exams/'+id:'exams',{title:$('#e-title').value,minutes:$('#e-duration').valueAsNumber,opens:datetime('#e-opens'),
                closes:datetime('#e-closes'),ids,version:src.version});
        });
    updateSelection();
}
function updateSelection(){
    const checked=Array.from(fields.querySelectorAll('[name=qid]:checked'),x=>question(x.value));
    $('#selection').textContent='已选 '+checked.length+' 题，共 '+point(checked.reduce((sum,q)=>sum+q.points,0))+'。发布后会保存当时的题目和标准答案。';
}
function reviewItem(q,i,a){
    const refs=a.work.mediaRefs?.[i]||[];
    const media=refs.map(r=>{
        const src='https://chasulu.w7s.cloud/ds-class-scores/dual/api/admin/attempts/'+a.id+'/media/'+encodeURIComponent(r.key);
        return '<div>'+escapeHTML(r.name)+(r.kind==='image'?'<img class="attachment" loading="lazy" alt="考生图片附件" src="'+src+'">':'<audio class="attachment" controls preload="metadata" src="'+src+'"></audio>')+'</div>';
    }).join('');
    const score=a.score?.values[i];
    const grade=q.section>=3 && a.submitted?'<label class="field">得分（满分 '+number(q.points)+'）<input type="number" data-mark="'+i+'" min="0" max="'+q.points+'" step="any" value="'+(score??'')+'" placeholder="待批阅"></label>':'';
    return '<section class="review-item"><h3>'+String(i+1)+'. '+escapeHTML(q.prompt)+'</h3><small>'+sections[q.section]+' · '+point(q.points)+
        (a.submitted&&q.section<3?' · 得分 '+point(score):'')+'</small><h4>考生作答</h4><pre class="answer">'+escapeHTML(formatAnswer(q,a.work.answers[i]))+'</pre>'+media+reference(q)+grade+'</section>';
}
async function review(id){
    const a=await api('attempts/'+id), subject=[],objective=[];
    a.bank.forEach((q,i)=>(q.section>=3?subject:objective).push(reviewItem(q,i,a)));
    const summary=a.score?'客观题 '+point(a.score.auto)+'　·　已评主观题 '+point(a.score.manual)+'　·　'+(a.score.pending?'待批 '+a.score.pending+' 题':'总分 '+point(a.score.total)):'已登记'+(a.started?'，正在答题。':'，尚未进入试卷。');
    const body='<div><b>'+escapeHTML(a.name)+'　'+escapeHTML(a.student)+'</b>　'+escapeHTML(a.title)+'<p class="muted">'+summary+'</p></div>'+
        (subject.length?'<div><h3>主观题</h3>'+subject.join('')+'</div>':'')+
        (objective.length?'<details><summary>客观题明细（'+objective.length+' 题）</summary>'+objective.join('')+'</details>':'')+
        (a.submitted?'<label class="field">管理员评语<textarea id="comment" rows="3" maxlength="5000">'+escapeHTML(a.comment)+'</textarea></label>':'');
    dialog(a.submitted?'批阅答卷':'答题进度',body,'保存批阅',a.submitted?async()=>{
        const marks={};for(const input of fields.querySelectorAll('[data-mark]'))if(input.value!=='')marks[input.dataset.mark]=input.valueAsNumber;
        await api('attempts/'+id+'/grade',{version:a.grade_version,marks,comment:$('#comment').value});
    }:null);
}
async function act(name,id){
    if(name==='close'){panel.close();return;}
    if(name==='stop'){
        const active=db.attempts.filter(a=>a.started&&!a.submitted).length;
        dialog('关闭管理后台','<p>'+(active?'当前有 '+active+' 份答卷正在作答。':'')+'关闭后将暂停接收答案，已保存的试卷和成绩会保留。</p>',
            '确认关闭后台',async()=>{
                await api('stop',{});db=null;
                $('#heading').textContent='后台已关闭';$('#subhead').textContent='下次双击「模拟考管理台.exe」即可继续使用。';
                $('#primary-action').replaceChildren();$('#stats').replaceChildren();$('#content').replaceChildren();$('#stop').hidden=true;
                return '本机服务已停止。';
            });return;
    }
    if(name==='refresh'){await refresh();notify('数据已刷新。');return;}
    if(name==='import'){
        dialog('导入离线答卷','<p>在单机版交卷后，打开「练习设置」，选择「导出此答卷」。导入后可在这里批阅。</p><label class="field">答卷 JSON 文件<input id="offline-file" type="file" accept=".json,application/json" required></label>',
            '导入答卷',async()=>{
                const file=$('#offline-file').files[0];
                if(file.size>128*1048576)throw Error('答卷文件超过 128 MB。');
                let data;try{data=JSON.parse(await file.text());}catch{throw Error('文件不是有效的答卷 JSON。');}
                const result=await api('import',data);
                return result.existing?'这份答卷已经导入过，保留了之前的批阅。':'已导入离线答卷。';
            });return;
    }
    if(name==='new-question'||name==='edit-question'){editQuestion(id);return;}
    if(name==='new-exam'||name==='edit-exam'||name==='clone'){editExam(id,name==='clone');return;}
    if(name==='select-all'||name==='select-none'){
        for(const cb of fields.querySelectorAll('[name=qid]'))cb.checked=name==='select-all';
        updateSelection();return;
    }
    if(name==='see-question'){const q=question(id);dialog('归档试题','<h3>'+escapeHTML(q.prompt)+'</h3>'+reference(q));return;}
    if(name==='archive'){const q=question(id);dialog('归档试题','<p>归档后，已发布试卷保留此题。题库可通过「含归档」查看。</p><pre class="answer">'+escapeHTML(q.prompt)+'</pre>',
        '确认归档',()=>api('questions/'+id+'/archive',{version:q.version}));return;}
    if(name==='discard'){
        const e=exam(id);dialog('删除草稿','<p>删除《'+escapeHTML(e.title)+'》的组卷草稿？题目仍保存在题库。</p>',
            '确认删除',()=>api('exams/'+id+'/discard',{version:e.version}));return;
    }
    if(name==='admission'){
        const e=exam(id),label=e.paused?'恢复入场':'暂停入场';
        dialog(label,'<p>'+escapeHTML(e.title)+'</p><p class="muted">'+(e.paused?'按照试卷的开放时段重新接收考生。':'暂停接收新考生。已经开始答题的考生可以继续到交卷。')+'</p>',
            '确认'+label,()=>api('exams/'+id+'/admission',{version:e.version,paused:!e.paused}));return;
    }
    if(name==='publish'){const e=exam(id);dialog('发布试卷','<p>发布《'+escapeHTML(e.title)+'》后，考生可在开放时段从考试入口登记。</p><p class="muted">'+e.ids.length+
        ' 道题　·　'+e.minutes+' 分钟。题目和标准答案将随卷保存。</p>','确认发布',()=>api('exams/'+id+'/publish',{version:e.version}));return;}
    if(name==='copy-link'){
        const link='https://chasulu.w7s.cloud/ds-class-scores/dual/exam/'+id;
        try{await navigator.clipboard.writeText(link);notify('已复制考生入口。');}
        catch{dialog('考生入口','<label class="field">考试地址<input readonly id="copy-url" value="'+escapeHTML(link)+'"></label>');$('#copy-url').select();}
        return;
    }
    if(name==='snapshot'){
        const e=exam(id),data=await api('exams/'+id+'/snapshot');
        dialog(e.title,'<p class="muted">已发布试卷　·　'+data.bank.length+' 题　·　'+point(e.maximum)+'</p>'+data.bank.map((q,i)=>
            '<section class="review-item"><h3>'+(i+1)+'. '+escapeHTML(q.prompt)+'</h3><small>'+sections[q.section]+' · '+point(q.points)+'</small>'+
            (q.options?'<pre class="answer">'+escapeHTML(q.options.map((v,j)=>String.fromCharCode(65+j)+'　'+v).join('\n'))+'</pre>':'')+reference(q)+'</section>').join(''));return;
    }
    if(name==='review')await review(id);
}
document.addEventListener('click',e=>{
    const b=e.target.closest('button');if(!b||saveBusy)return;
    if(b.dataset.tab && db){
        tab=b.dataset.tab;history.replaceState(null,'','https://chasulu.w7s.cloud/ds-class-scores/dual/admin?tab='+tab);notify('');draw();refresh().catch(feedback);
    }else if(b.dataset.act)act(b.dataset.act,b.dataset.id).catch(feedback);
});
$('#close').onclick=()=>{if(!saveBusy)panel.close();};
panel.addEventListener('cancel',e=>{if(saveBusy)e.preventDefault();});
$('#form').onsubmit=async e=>{
    e.preventDefault();if(!dialogSave||saveBusy)return;
    saveBusy=true;const submit=$('#panel-foot [type=submit]');submit.disabled=true;
    try{const result=await dialogSave();panel.close();if(db)await refresh();notify(typeof result==='string'?result:'已保存。');}
    catch(error){feedback(error);}
    finally{saveBusy=false;submit.disabled=false;}
};
document.addEventListener('input',e=>{if(e.target.id==='search'){filter.search=e.target.value;rows();}});
document.addEventListener('change',e=>{
    if(e.target.name==='qid'){updateSelection();return;}
    const key=({section:'section','exam-filter':'exam','status-filter':'status',archived:'archived'})[e.target.id];
    if(key){filter[key]=key==='archived'?e.target.checked:e.target.value;rows();}
});
async function boot(){
    const key=location.hash.slice(1);
    if(key){history.replaceState(null,'',location.pathname+location.search);await api('login',{key});}
    await refresh();
}
boot().catch(e=>{
    $('#content').innerHTML='<section class="sheet locked"><h2>打开管理台</h2><p>'+escapeHTML(e.message)+'</p></section>';
    $('#primary-action').innerHTML='';
});
window.addEventListener('focus',()=>{if(db&&!panel.open)refresh().catch(feedback);});
setInterval(()=>{if(db && tab==='records' && !panel.open && !document.hidden)refresh().catch(feedback);},10000);
