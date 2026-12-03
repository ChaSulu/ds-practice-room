function attachManaged() {
    const api = 'https://chasulu.w7s.cloud/ds-class-scores/dual/api/paper/' + managed.id + '/';
    const banner = document.createElement('div');
    banner.setAttribute('role','status');
    banner.id='sync-message';
    banner.hidden=true;
    document.body.append(banner);
    const style=document.createElement('style');
    style.textContent='#sync-message{position:fixed;bottom:12px;left:50%;transform:translateX(-50%);z-index:18;background:#253b56;color:white;border-radius:8px;padding:9px 16px;font:14px "Microsoft YaHei",sans-serif;max-width:85vw}#sync-message[hidden]{display:none}';
    document.head.append(style);
    const tile=document.createElement('canvas');
    tile.width=185;tile.height=135;
    const ctx=tile.getContext('2d');
    ctx.translate(12,90);ctx.rotate(-0.40);ctx.fillStyle='rgba(100,122,148,.085)';ctx.font='13px "Microsoft YaHei",sans-serif';
    ctx.fillText(personName+' '+personNumber,0,0,168);
    $('#main').style.backgroundImage='url('+tile.toDataURL()+')';
    document.title=paperTitle+' · 模拟考试';
    const work=()=>({answers:state.answers,flagged:state.flagged,richAnswers:state.richAnswers||{},mediaRefs:state.mediaRefs||{}});
    const draftWindow=30000;
    let saved=JSON.stringify(work()), revision=managed.revision, timer, due=0, sending=null, chain=Promise.resolve();
    let submitting=false, conflict=false, retryAfter=0;
    const remembered=()=>{try{return JSON.parse(sessionStorage.getItem(KEY))}catch{return null}};
    const previous=remembered();
    if(previous && !state.submitted && state.openedAt) {
        // A reload may race a save already received by the server. Keep any edits made during that request.
        if(previous.pending && (previous.revision===revision ||
            (previous.revision+1===revision && previous.sending===saved))) Object.assign(state,previous.pending);
        if(indices.includes(previous.index)) state.index=previous.index;
        if(['preview','question'].includes(previous.view)) state.view=previous.view;
        state.editorModes=previous.editorModes||{};
    }
    function remember() {
        try {
            const current=work();
            sessionStorage.setItem(KEY,JSON.stringify({revision,index:state.index,view:state.view,editorModes:state.editorModes,
                pending:JSON.stringify(current)===saved?null:current,sending}));
            return true;
        } catch {return false;}
    }
    function message(t) {
        banner.textContent=t;banner.hidden=!t;
        const label=$('#save-state');
        if(label)label.textContent=t || saveLabel();
    }
    function saveLabel() {return JSON.stringify(work())===saved?'答卷已保存到后台':'答卷等待同步到后台';}
    async function request(action, options={}) {
        const res=await fetch(api+action,{cache:'no-store',...options});
        if(!res.ok) {
            const detail=await res.json().catch(()=>({}));
            const e=new Error(detail.error||'后台连接失败。');e.status=res.status;throw e;
        }
        return res;
    }
    function post(action,body,keepalive=false) {
        return request(action,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),keepalive}).then(r=>r.json());
    }
    function enqueue(task){
        const next=chain.then(task);
        chain=next.catch(()=>{});
        return next;
    }
    function handleError(error) {
        if(error.status===409) conflict=true;
        message(error.status?error.message:'连接不到本机后台。请保持后台运行，恢复后会重试。');
    }
    async function send(final,leaving=false) {
        const payload=JSON.stringify(work());
        if(!final && (payload===saved || conflict || state.submitted))return;
        const body={revision,work:JSON.parse(payload)};
        sending=payload;remember();
        let result;
        try {result=await post(final?'submit':'save',body,leaving&&new Blob([JSON.stringify(body)]).size<60000);}
        finally {sending=null;}
        if(result.submitted){state.submitted=result.submitted;location.reload();return;}
        revision=result.revision;saved=payload;remember();message('');
    }
    function flushDraft(leaving=false) {
        clearTimeout(timer);due=0;
        if(submitting)return;
        enqueue(()=>send(false,leaving)).catch(e=>{
            handleError(e);if(!conflict)saveSoon(2500,true);
        });
    }
    function saveSoon(delay=draftWindow,retrying=false) {
        if(!state.openedAt||state.submitted||submitting||conflict)return;
        const payload=JSON.stringify(work());
        if(payload===saved)return;
        // Larger answers cannot use a keepalive request on exit.
        if(!retrying && new Blob([payload]).size>=59000)delay=Math.min(delay,260);
        // Continuous typing cannot postpone a checkpoint; save later edits immediately near the deadline.
        const now=Date.now(),next=retrying?now+delay:Math.max(now,Math.min(now+delay,state.deadline-5000));
        if(due && due<=next)return;
        clearTimeout(timer);due=next;
        timer=setTimeout(flushDraft,next-now);
    }
    function changed() {
        saveSoon(remember()?draftWindow:260);
        const label=$('#save-state');if(label&&!banner.textContent)label.textContent=saveLabel();
    }
    async function submit() {
        if(submitting||conflict||Date.now()<retryAfter)return;
        clearTimeout(timer);due=0;submitting=true;message('正在交卷…');
        try{await enqueue(()=>send(true));}
        catch(e){submitting=false;retryAfter=Date.now()+2000;handleError(e);saveSoon(2500,true);}
    }
    async function start() {
        try {
            const r=await post('start',{});
            if(r.submitted){location.reload();return;}
            state.openedAt=r.openedAt;state.deadline=r.deadline;state.entry=null;message('');navigate('question');tick();
        } catch(e){message(e.status?e.message:'连接不到本机后台，暂时无法开始考试。');}
    }
    function tools(){
        $('#practice-tools').innerHTML='<div class="tool-section">'+(state.openedAt?btn('preview','整卷预览'):'')+
            (state.submitted?btn('results','查看成绩'):'')+'</div><small id="save-state"></small>';
        $('#save-state').textContent=banner.textContent || (state.submitted?'答卷已提交':state.openedAt?saveLabel():'答题时间从进入试卷开始计算');
        $('#tools-dialog').showModal();
    }
    async function upload(key,blob,name,kind) {
        const extension=name.split('.').pop().toLowerCase();
        const fallback={jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',gif:'image/gif',bmp:'image/bmp',avif:'image/avif',webp:'image/webp',
            mp3:'audio/mpeg',m4a:'audio/mp4',wav:'audio/wav',webm:'audio/webm',ogg:'audio/ogg',flac:'audio/flac',aac:'audio/aac'};
        await request('media/'+key,{method:'POST',headers:{'Content-Type':blob.type||fallback[extension]||(kind==='image'?'image/png':'audio/webm')},body:blob});
    }
    async function checkStatus(){
        if(document.hidden||submitting||!state.openedAt)return;
        try {
            const s=await (await request('status')).json();
            if((!state.submitted && s.submitted) || (state.submitted && s.gradeVersion!==managed.gradeVersion))location.reload();
        } catch {}
    }
    window.addEventListener('pagehide',()=>{
        if(!state.openedAt||state.submitted||conflict||submitting||JSON.stringify(work())===saved)return;
        remember();
        const payload=JSON.stringify({revision,work:work()});
        if(new Blob([payload]).size<60000)navigator.sendBeacon(api+'save',new Blob([payload],{type:'application/json'}));
    });
    document.addEventListener('visibilitychange',()=>{if(document.hidden)flushDraft(true);else checkStatus();});
    window.addEventListener('online',()=>flushDraft());
    setInterval(checkStatus,5000);
    saveSoon();
    return {changed,start,submit,tools,upload,media:key=>request('media/'+key).then(r=>r.blob())};
}
