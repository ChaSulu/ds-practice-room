/* Shared classroom entry for the two local course previews. */
(() => {
    'use strict';
    const api='https://chasulu.w7s.cloud/ds-class-scores/dual/api/class/';
    const published = /^https?:/.test(api);
    const read=(store,key)=>JSON.parse(store.getItem(key)||'null');
    const uid=()=>crypto.randomUUID();
    const escape=value=>String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
    async function request(path,{body,token}={}) {
        const headers={};
        if (token) headers.Authorization='Bearer '+token;
        if (body) headers['Content-Type']='application/json';
        const response=await fetch(api+path,{method:body?'POST':'GET',headers,
            body:body?JSON.stringify(body):undefined,cache:'no-store',signal:AbortSignal.timeout(8500)});
        const data=await response.json().catch(()=>({}));
        if (!response.ok) {
            const value=response.headers.get('Retry-After');
            const retryAfter=value && (/^[0-9]+$/.test(value)?Date.now()+Number(value)*1000:Date.parse(value));
            throw Object.assign(new Error(data.error||'暂时无法连接班级服务。'),{status:response.status,retryAfter});
        }
        return data;
    }

    let jobsDB;
    function queueDB() {
        if (!jobsDB) jobsDB=new Promise((resolve,reject)=>{
            const open=indexedDB.open('classroom-local-delivery-v1',1);
            open.onupgradeneeded=()=>open.result.createObjectStore('jobs',{keyPath:'key'});
            open.onsuccess=()=>resolve(open.result);
            open.onerror=()=>{jobsDB=null;reject(open.error);};
        });
        return jobsDB;
    }
    async function changeJob(key,edit) {
        const db=await queueDB();
        return new Promise((resolve,reject)=>{
            const tx=db.transaction('jobs','readwrite'),store=tx.objectStore('jobs'),find=store.get(key);
            find.onsuccess=()=>{
                const result=edit(find.result);
                if (result===null) store.delete(key);
                else if (result) store.put(result);
            };
            tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);
        });
    }
    async function getJobs() {
        const db=await queueDB();
        return new Promise((resolve,reject)=>{
            const get=db.transaction('jobs').objectStore('jobs').getAll();
            get.onsuccess=()=>resolve(get.result);get.onerror=()=>reject(get.error);
        });
    }
    let delivering=false,wakeTimer;
    function wake(delay=150) {
        clearTimeout(wakeTimer);wakeTimer=setTimeout(()=>deliver().catch(()=>{}),delay);
    }
    function nextDelivery(job) {
        return Math.max(job.sendAt||0,job.retryAt||0,job.lease||0);
    }
    const receiptsKey='classroom.recentDeliveryReceipts';
    function recentReceipts() {
        try {return read(window.localStorage,receiptsKey)||[];} catch {return [];}
    }
    function rememberReceipt(job,result) {
        if (!job.signature || result.revision!==job.revision) return;
        try {
            const store=window.localStorage;
            const receipts=recentReceipts().filter(item=>item.key!==job.key).slice(0,31);
            receipts.unshift({key:job.key,signature:job.signature,revision:job.revision,
                submitted:Boolean(job.payload.submitted),time:Date.now()});
            store.removeItem(receiptsKey);
            store.setItem(receiptsKey,JSON.stringify(receipts));
        } catch {} // Lack of storage only disables cross-page deduplication.
    }
    async function deliver() {
        if (delivering||!navigator.onLine) return;
        delivering=true;
        try {
            for (const job of await getJobs()) {
                let claimed=false;
                await changeJob(job.key,latest=>{
                    if (!latest || latest.revision!==job.revision || nextDelivery(latest)>Date.now()) return;
                    claimed=true;return {...latest,lease:Date.now()+10500};
                });
                if (!claimed) continue;
                try {
                    const receipt=await request('sync',{body:job.payload,token:job.token});
                    if (receipt.ok!==true) throw Error('答卷尚未确认。');
                    await changeJob(job.key,latest=>{
                        if(latest?.revision!==job.revision)return;
                        rememberReceipt(job,receipt);
                        return null;
                    });
                } catch(error) {
                    await changeJob(job.key,latest=>{
                        if (!latest || latest.revision!==job.revision || latest.token!==job.token) return;
                        const failures=latest.failures+1;
                        const held=[400,401,403,409,429].includes(error.status);
                        const delay=held?300000:Math.min(60000,1500*2**Math.min(failures,6));
                        const retryAt=error.retryAfter?Math.max(Date.now()+200,error.retryAfter):Date.now()+delay;
                        return {...latest,failures,held,lease:0,retryAt};
                    });
                }
            }
        } finally {
            delivering=false;
            const pending=await getJobs();
            if (pending.length) wake(Math.max(100,Math.min(...pending.map(nextDelivery))-Date.now()));
        }
    }
    async function reconnect(course,profile) {
        // Each queued result keeps the identity under which the paper was actually written.
        for (const item of await getJobs()) {
            if (item.course!==course || item.student!==profile.student) continue;
            await changeJob(item.key,job=>job && job.token!==profile.token ? {...job,token:profile.token,failures:0,retryAt:0,lease:0,held:false}:undefined);
        }
        wake();
    }
    async function resumeJobs() {
        for (const item of await getJobs()) {
            if (item.held || !item.retryAt) continue;
            await changeJob(item.key,job=>job && !job.held ? {...job,retryAt:0}:undefined);
        }
        wake();
    }
    function installStyle() {
        if (document.getElementById('course-class-style')) return;
        const style=document.createElement('style');style.id='course-class-style';
        style.textContent=[
            '.class-actions{display:inline-flex;gap:9px;align-items:center;flex-wrap:wrap}.class-actions button{border:0;background:transparent;color:inherit;font:inherit;cursor:pointer;padding:3px}.class-actions button:hover{text-decoration:underline}.class-dialog{width:min(420px,calc(100vw - 24px));padding:0;border:1px solid #cbd6e0;border-radius:8px;color:#293b50;background:#fff;box-shadow:0 14px 55px #19283844;font:14px/1.6 system-ui,"Microsoft YaHei",sans-serif;text-align:left}.class-dialog::backdrop{background:#21364a70}',
            '.class-dialog h2{margin:0;font-size:20px;line-height:1.4}.class-dialog h3{font-size:15px;margin:1em 0 .25em}.class-dialog p{margin:.4em 0 1em;white-space:pre-line}.class-panel{padding:21px;box-sizing:border-box;max-height:85dvh;overflow:auto}.class-row{display:flex;align-items:center;justify-content:space-between;gap:10px}.class-dialog button{font:inherit;cursor:pointer;background:white;color:#325575;border:1px solid #beccda;border-radius:5px;padding:6px 11px}.class-dialog button.class-primary{background:#296ab0;color:white;border-color:#296ab0}.class-dialog button[disabled]{opacity:.55}.class-dialog .class-close{border:0;font-size:22px;padding:0 4px}.class-dialog .class-field{display:grid;gap:4px;margin:12px 0}.class-field input,.class-dialog select{min-width:0;box-sizing:border-box;padding:7px 8px;border:1px solid #aabccd;border-radius:4px;font:inherit}.class-foot{display:flex;flex-wrap:wrap;gap:8px;margin-top:15px}.class-status{color:#a13a32}.class-board-item{display:flex;gap:14px;padding:8px 0;border-bottom:1px solid #e5eaf0;align-items:center}.class-board-item strong{margin-left:auto;white-space:nowrap}.class-news article+article{border-top:1px solid #dde4eb}.class-news{overflow-wrap:anywhere}.class-dialog form{margin:0}.class-dialog .class-hint{color:#586c80;font-size:13px}.class-dialog input[type=checkbox]{vertical-align:middle;margin-right:5px}.class-dialog [hidden]{display:none!important}',
            '.practice-links .class-actions{color:inherit}.top-left .class-actions{font-size:12px;flex-wrap:nowrap;gap:2px}.top-left .class-actions .class-rank{display:none}.ds-class-tools{display:flex;align-items:center;font-size:13px;white-space:nowrap}.ds-class-tools .class-actions{flex-wrap:nowrap}.ds-class-tools:empty{display:none}@media(max-width:680px){.top-left .class-actions{margin-left:0}.ds-class-tools .class-rank{display:none}.ds-class-tools button{padding:2px}.class-panel{padding:16px}.class-actions{gap:4px}}'
        ].join('');
        document.head.append(style);
    }
    function create(course) {
        if (!/^https?:$/.test(location.protocol)) return null;
        function availableStore(name) {
            try {
                const store=window[name],test='preview.classroom.storagecheck';
                store.setItem(test,'1');store.removeItem(test);return store;
            } catch {return null;}
        }
        const sessionStorage=availableStore('sessionStorage');
        if(!sessionStorage)return null;
        const persistentStorage=availableStore('localStorage');
        const localStorage=persistentStorage||{
            getItem:key=>sessionStorage.getItem('temporary.'+key),
            setItem:(key,value)=>sessionStorage.setItem('temporary.'+key,value),
            removeItem:key=>sessionStorage.removeItem('temporary.'+key)
        };
        const prefix='preview.classroom.'+course+'.',sessionKey='preview.classroom.account';
        let selected=read(sessionStorage,sessionKey)||read(localStorage,sessionKey);
        const profile=selected?.token?selected:null;
        const profileKey=base=>profile?'class.'+course+'.'+encodeURIComponent(profile.student)+'.'+base:base;
        const signalsKey='preview.classroom.switch';
        const logoutPrefix='classroom.pendingLogout.';
        const logoutStore=persistentStorage||sessionStorage;
        async function sendPendingLogouts() {
            if (!published || !navigator.onLine) return;
            await Promise.all(Object.keys(logoutStore).filter(key=>key.startsWith(logoutPrefix)).map(async key=>{
                const token=logoutStore.getItem(key);
                if (!token) return;
                try { await request('logout',{body:{course},token}); }
                catch(error) { if (error.status!==401 && error.status!==403) return; }
                logoutStore.removeItem(key);
            }));
        }
        let config,context,dialog,currentButton,currentRankable,entryRetry,accountReady=false,entryMessage='';
        const seen=new Map();
        const courseTitle=course==='oop'?'面向对象的程序设计':'数据结构';
        function dismiss() {dialog?.close();dialog?.remove();dialog=null;}
        function panel(title,html,close=true) {
            dismiss();installStyle();
            dialog=document.createElement('dialog');dialog.className='class-dialog';dialog.setAttribute('aria-label',title);
            dialog.innerHTML='<div class="class-panel"><div class="class-row"><h2>'+escape(title)+'</h2>'+
                (close?'<button type="button" class="class-close" aria-label="关闭">×</button>':'')+'</div>'+html+'</div>';
            document.body.append(dialog);
            if (close) dialog.querySelector('.class-close').onclick=dismiss;
            dialog.addEventListener('cancel',event=>{event.preventDefault();if(close)dismiss();});
            dialog.showModal();return dialog;
        }
        function announcements() {
            return (config?.announcements||[]).map(item=>'<article><h3>'+escape(item.title)+'</h3><p>'+escape(item.body)+'</p></article>').join('');
        }
        function news() {
            const html=announcements();
            if (!html) return;
            const box=panel('班级公告','<div class="class-news">'+html+'</div><div class="class-foot"><button type="button" class="class-primary">我知道了</button></div>');
            box.querySelector('.class-primary').onclick=dismiss;
        }
        async function activate(value,remember) {
            if (published && profile?.token && profile.student!==value.student) {
                logoutStore.setItem(logoutPrefix+uid(),profile.token);
            }
            if (value.token && remember) localStorage.setItem(sessionKey,JSON.stringify(value));
            else localStorage.removeItem(sessionKey);
            sessionStorage.setItem(sessionKey,JSON.stringify(value));
            sessionStorage.removeItem('preview.classroom.oop.announced');
            sessionStorage.removeItem('preview.classroom.ds.announced');
            localStorage.setItem(signalsKey,uid());
            if (published) {
                await sendPendingLogouts();
            } else if (!value.token && navigator.onLine) {
                await request('logout',{body:{course}}).catch(()=>{});
            }
            location.reload();
        }
        function guest() {
            if (profile) {activate({guest:true},false);return;}
            selected={guest:true};sessionStorage.setItem(sessionKey,JSON.stringify(selected));
            dismiss();mountButtons();
        }
        function login(required=false) {
            const html='<p class="class-hint">'+escape(entryMessage||config.loginText||'输入班级学号，或直接开始匿名练习。')+'</p>'+
                '<form><label class="class-field">学号<input name="student" required autocomplete="username" maxlength="40"></label>'+
                '<label class="class-field">昵称（选填）<input name="name" maxlength="36" autocomplete="nickname"></label>'+
                (persistentStorage?'<label><input type="checkbox" name="remember">记住这台设备</label>':'')+'<p class="class-status" role="alert"></p>'+
                '<div class="class-foot"><button class="class-primary" type="submit">'+escape(config.loginButton||'进入考场')+'</button>'+
                '<button type="button" data-guest>匿名练习</button></div></form>'+
                (announcements()?'<details class="class-news"><summary>班级公告 · '+escape(config.announcements[0].title)+'</summary>'+announcements()+'</details>':'');
            const box=panel(config.loginTitle||courseTitle+' · 班级登录',html,!required);
            box.querySelector('[data-guest]').onclick=guest;
            const form=box.querySelector('form');
            form.onsubmit=async event=>{
                event.preventDefault();const button=form.querySelector('[type=submit]'),message=form.querySelector('[role=alert]');
                button.disabled=true;message.textContent='正在核对学号…';
                try {
                    const details=Object.fromEntries(new FormData(form));
                    const identity=await request('login',{body:{course,student:details.student.trim(),name:details.name.trim()}});
                    if (dialog===box) activate(identity,Boolean(form.elements.remember?.checked));
                } catch(error) {
                    if(dialog!==box)return;
                    button.disabled=false;message.textContent=error.status?error.message:'当前无法核对学号，可以先匿名练习。';
                }
            };
        }
        function account() {
            if (!profile) { login(); return; }
            const box=panel('班级账号','<p>'+escape(profile.name)+' · '+escape(profile.student)+'</p>'+
                '<div class="class-foot">'+(context?.allowRank!==false?'<button class="class-primary" data-rank>查看班级排名</button>':'')+
                (announcements()?'<button data-news>班级公告</button>':'')+
                '<button data-switch>切换学号</button><button data-out>退出登录</button></div>');
            box.querySelector('[data-rank]')?.addEventListener('click',rank);
            box.querySelector('[data-news]')?.addEventListener('click',news);
            box.querySelector('[data-switch]').onclick=()=>login();
            box.querySelector('[data-out]').onclick=()=>activate({guest:true},false);
        }
        async function rank() {
            if (!profile){login();return;}
            const {paper='teacher',mode='practice',label=courseTitle}=context||{};
            const box=panel('班级排名','<p>'+escape(label)+'</p>'+
                (paper==='teacher'?'<label>模式 <select aria-label="排名模式"><option value="practice">自由练习</option><option value="exam">全真模拟考</option></select></label>':'')+
                '<div data-results aria-live="polite"></div>');
            const out=box.querySelector('[data-results]'),select=box.querySelector('select');
            if(select) select.value=mode==='exam'?'exam':'practice';
            let queryId=0;
            async function update(){
                const current=++queryId;out.textContent='正在读取成绩…';
                try {
                    const data=await request('rank?'+new URLSearchParams({course,paper,mode:select?select.value:mode}),{token:profile.token});
                    if(current!==queryId)return;
                    const rows=data.rows||[];
                    out.innerHTML=(rows.length?rows.map(item=>'<div class="class-board-item"><b>'+escape(item.rank)+'</b><span>'+
                        escape(item.name)+(item.own?'（我）':'')+'</span><strong>'+escape(item.score)+' / '+escape(item.maxScore)+'</strong></div>').join(''):
                        '<p>暂时没有已评完的答卷。</p>')+'<small>按学号取本卷最高分，同分并列。</small>';
                    const pending=Array.isArray(data.pending)?data.pending.length:Number(data.pending)||0;
                    if(pending)out.insertAdjacentHTML('beforeend','<p>另有 '+pending+' 份答卷待评分。</p>');
                } catch(error) {if(current===queryId)out.textContent=error.status?error.message:'暂时无法读取排名。';}
            }
            if(select)select.onchange=update;
            await update();
        }
        function mountButtons() {
            if (!config?.enabled || !context?.host) return;
            const host=context.host;
            const canRank=Boolean(profile) && context.allowRank!==false;
            if (currentButton?.parentElement===host && currentRankable===canRank) return;
            currentRankable=canRank;
            currentButton?.remove();
            installStyle();currentButton=document.createElement('span');currentButton.className='class-actions';
            const button=document.createElement('button');button.type='button';button.textContent=profile?'班级账号':'班级登录';button.onclick=account;
            currentButton.append(button);
            if (canRank) {
                const view=document.createElement('button');view.type='button';view.textContent='班级排名';view.className='class-rank';view.onclick=rank;
                currentButton.prepend(view);
            }
            host.append(currentButton);
        }
        function mount(options) { context=options;mountButtons(); }
        function track(summary) {
            if (!profile || !summary?.id || !summary.started || summary.allowRank===false || (summary.mode==='bank' && !summary.submitted)) return;
            const {allowRank,...fields}=summary;
            const payload={...fields,course};
            const signature=JSON.stringify(payload);
            if (seen.get(summary.id)===signature) return;
            seen.set(summary.id,signature);
            const key=JSON.stringify([course,profile.student,summary.id]);
            changeJob(key,prior=>{
                const last=published?recentReceipts().find(item=>item.key===key):null;
                if (!summary.submitted && (prior?.payload.submitted || last?.submitted)) return;
                if (prior?.signature===signature || (!prior && last?.signature===signature)) return;
                const revision=Math.max(Date.now(),(prior?.revision||0)+1,(last?.revision||0)+1);
                // Keep every change locally. The first draft is due within a minute;
                // after that the administrator gets at most one draft every five minutes.
                const standardPaper=summary.paper==='teacher' || (summary.paper.startsWith('set-') && ['exam','practice'].includes(summary.mode));
                const batchDraft=published && course==='oop' && standardPaper && !summary.submitted;
                let sendAt=0;
                if (batchDraft) {
                    const draftDue=last?last.time+300000:Date.now()+60000;
                    sendAt=prior?.lease>Date.now()?Date.now()+300000:prior?.sendAt||draftDue;
                }
                const retryAt=batchDraft?(prior?.retryAt||0):0;
                return {key,student:profile.student,course,token:profile.token,revision,signature:published?signature:null,sendAt,failures:0,retryAt,payload:{...payload,revision}};
            }).then(()=>wake(summary.submitted?50:450)).catch(()=>seen.delete(summary.id));
        }
        let visitor=localStorage.getItem('preview.classroom.visitor');
        if (!visitor) {visitor=uid();localStorage.setItem('preview.classroom.visitor',visitor);}
        function visit(view) {
            if (!config?.enabled) return;
            request('visit',{body:{course,visitor,view},token:accountReady?profile?.token:null}).catch(()=>{});
        }
        async function boot() {
            clearTimeout(entryRetry);
            wake();
            sendPendingLogouts().catch(()=>{});
            try {
                const latest=await request('config?course='+course);
                if (!latest.enabled) return;
                config=latest;
                entryMessage='';
                sessionStorage.setItem(prefix+'config',JSON.stringify(config));
            } catch(error) {
                if(!published && (error.status===404 || error.status===405))return;
                config=read(sessionStorage,prefix+'config');
                if(published) {
                    entryMessage=error.status===429?'班级服务当前限流，可以先匿名练习，或稍后用学号入场。':'暂时连接不到班级服务，可以先匿名练习，或恢复网络后再用学号入场。';
                    config ||= {enabled:true,announcements:[]};
                    mountButtons();
                    if(!selected && !dialog) login(true);
                }
                entryRetry=setTimeout(boot,Math.max(30000,(error.retryAfter||0)-Date.now()));
                if(published)return;
            }
            if (!config?.enabled) return;
            if (profile) {
                try {
                    const current=await request('me?course='+course,{token:profile.token});
                    if (current.name!==profile.name && current.student===profile.student) {
                        const updated=JSON.stringify({...profile,name:current.name});
                        sessionStorage.setItem(sessionKey,updated);
                        if(read(localStorage,sessionKey)?.token===profile.token) localStorage.setItem(sessionKey,updated);
                        location.reload();return;
                    }
                    accountReady=true;
                    reconnect(course,profile).catch(()=>{});
                } catch(error) {
                    if(error.status===401||error.status===403){
                        if(read(localStorage,sessionKey)?.student===profile.student)localStorage.removeItem(sessionKey);
                        sessionStorage.removeItem(sessionKey);sessionStorage.removeItem(prefix+'announced');
                        location.reload();return;
                    }
                }
            }
            visit(true);mountButtons();wake();
            if (!published && !profile && selected?.guest) request('logout',{body:{course}}).catch(()=>{});
            if (!selected && !dialog) login(true);
            else if (accountReady && !sessionStorage.getItem(prefix+'announced')) {
                sessionStorage.setItem(prefix+'announced','1');news();
            }
        }
        window.addEventListener('storage',event=>{
            if(event.key!==signalsKey)return;
            sessionStorage.removeItem(sessionKey);sessionStorage.removeItem(prefix+'announced');
            location.reload();
        });
        window.addEventListener('online',()=>{resumeJobs().catch(()=>{});sendPendingLogouts().catch(()=>{});if(entryMessage || !config?.enabled || (profile && !accountReady))boot();});
        window.addEventListener('focus',()=>{if(config?.enabled)wake();});
        setInterval(()=>{if(!document.hidden)visit(false);},45000);
        if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot,{once:true});
        else boot();
        return {profile,key:profileKey,mount,track,rank};
    }
    window.PreviewClassroom={create};
})();
