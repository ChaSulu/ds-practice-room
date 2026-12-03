/* Integration with the existing exam page. All records stay in this browser. */
(() => {
    'use strict';
    const bankTool=()=>loadPreviewModule('oop-bank.js','OOPBank');
    const recordsTool=()=>loadPreviewModule('oop-records.js','OOPRecords');
    const allOrder=BANK.map((_,i)=>i);
    const namedPapers=[{id:'',title:examTitle,order:allOrder},...sourcePapers];

    function setURL(order,label,source='') {
        const url=new URL(previewHref('practice',null,false));
        url.searchParams.set('set',order.map(i=>i+1).join('.'));
        url.searchParams.set('name',label);
        if(source==='wrong') url.searchParams.set('from',source);
        return url;
    }
    function startSet(order,label,source) {
        const url=setURL(order,label,source);
        const draft=storedPaper((source==='wrong'?WRONG_SET_KEY_PREFIX:SET_KEY_PREFIX)+url.searchParams.get('set'),order.length);
        if (!draft?.submitted) url.searchParams.set('view','paper');
        location.assign(url);
    }
    function sets() {
        const items=[];
        for (let i=0;i<localStorage.length;i++) {
            const key=localStorage.key(i);
            const prefix=[SET_KEY_PREFIX,WRONG_SET_KEY_PREFIX].find(p=>key.startsWith(p));
            if (!prefix) continue;
            const order=parseQuestionSet(key.slice(prefix.length));
            if (!order) continue;
            const attempt=storedPaper(key,order.length);
            if (attempt?.openedAt) items.push({order,attempt,source:prefix===WRONG_SET_KEY_PREFIX?'wrong':''});
        }
        return items.sort((a,b)=>b.attempt.openedAt-a.attempt.openedAt);
    }
    function sourceAttempts() {
        const items=[];
        for(const paper of sourcePapers) for(const mode of ['exam','practice']) {
            const attempt=storedPaper(sourceStorageKey(paper.id,mode),paper.order.length);
            if(attempt?.openedAt) items.push({paper,order:paper.order,mode,attempt});
        }
        return items;
    }
    async function archive(attempt,order,isSet=customSet) {
        if (!attempt?.submitted) return;
        const questions=order.map(i=>catalogBank[i]);
        const mode=isSet?'bank':attempt.mode;
        const id=attempt.recordId || [mode,order.join('.'),attempt.openedAt,attempt.submitted].join('/');
        const label=attempt.setTitle || (isSet?'题集练习':mode==='exam'?'全真模拟考':'自由练习');
        const records=await recordsTool();
        await records.save({id,label,mode,indices:order,bank:questions,state:attempt,
            scores:questions.map((_,i)=>earned(i,attempt,questions)),
            readMedia:async key=>(await mediaTransaction('readonly',store=>store.get(key)))?.blob});
    }
    async function collectHistory() {
        for (const key of [OFFLINE_PAPER_ID,FREE_PRACTICE_KEY]) {
            const attempt=storedPaper(key,BANK.length);
            if (attempt?.submitted) await archive(attempt,allOrder,false);
        }
        for (const item of sets()) {
            if (item.attempt.submitted) await archive(item.attempt,item.order,true);
        }
        for (const item of sourceAttempts()) {
            if(item.attempt.submitted) await archive(item.attempt,item.order,false);
        }
    }
    function showDrafts() {
        const drafts=[...sets(),...sourceAttempts()].filter(s=>!s.attempt.submitted).sort((a,b)=>b.attempt.openedAt-a.attempt.openedAt);
        const body=$('#practice-tools');
        $('#tools-title').textContent='继续题集';
        body.replaceChildren();
        if (!drafts.length) body.insertAdjacentHTML('beforeend','<p class="practice-note">还没有进行中的题集练习。</p>');
        for (const {order,attempt,source,paper,mode} of drafts) {
            const title=paper?paper.title+' · '+(mode==='exam'?'全真模拟考':'自由练习'):attempt.setTitle || '同卷练习';
            const url=paper?new URL(sourceHref(paper.id,mode)):setURL(order,title,source);url.searchParams.set('view','paper');
            const line=document.createElement('p'),a=document.createElement('a');
            a.href=url.href;a.textContent=title+' · '+order.length+' 题 · 继续作答';
            line.append(a);body.append(line);
        }
        if (!$('#tools-dialog').open) $('#tools-dialog').showModal();
    }
    async function open(action) {
        const options={bank:catalogBank,sections:SECTIONS,startSet,papers:namedPapers};
        if (action==='catalog' || action==='build' || action==='invite') {
            const bank=await bankTool();
            bank.open({...options,tab:action==='invite'?'share':action});
        } else if (action==='share') {
            (await bankTool()).showShare(paperOrder,'练同一套');
        } else if (action==='drafts') {
            showDrafts();
        } else if (action==='paper-guide') {
            const papers=namedPapers.slice();
            for(const {order,attempt} of sets()) {
                if(!papers.some(p=>p.order.join('.')===order.join('.'))) papers.push({order,title:attempt.setTitle||'同卷练习'});
            }
            let selected=0;
            if (setOrder) {
                selected=papers.findIndex(p=>sourcePaper?p.id===sourcePaper.id:p.order.join('.')===setOrder.join('.'));
                if (selected<0) selected=papers.push({order:setOrder,title:paperTitle})-1;
            }
            (await bankTool()).guide({...options,papers,selected,openPaper:id=>location.assign(sourceHref(id,'practice','paper'))});
        } else if (action==='wrong-current') {
            const wrongOrder=indices.filter(i=>wrong(i)).map(i=>paperOrder[i]);
            if (wrongOrder.length) startSet(wrongOrder,'本卷错题重练','wrong');
            else confirmation('本卷错题','已评分的题目中没有失分题。','知道了',()=>{});
        } else {
            await collectHistory();
            (await recordsTool()).open({...options,tab:action,runHistory:async()=>{
                const runner=await loadPreviewModule('oop-runner.js','OOPRunner');
                return catalogBank.flatMap((q,index)=>q.section===4?runner.history(q).map(entry=>({...entry,index})):[]);
            }});
        }
    }
    window.OOPWorkbench={open,archive};
})();
