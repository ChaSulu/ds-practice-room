// Mounted before the first paint of a class-managed paper, including its review page.
(() => {
    const root=document.documentElement;
    const paper=location.pathname.split('/').pop();
    const endpoint='https://chasulu.w7s.cloud/ds-class-scores/dual/api/paper/'+encodeURIComponent(paper)+'/status';
    let generation=0, leaving=false, timer;
    function cover(message='正在核对当前班级身份…') {
        root.setAttribute('data-class-cover',message);
        generation++;
    }
    function leave() {
        if(leaving)return;
        leaving=true;
        cover('正在返回科目首页…');
        try {
            sessionStorage.removeItem('preview.classroom.account');
            sessionStorage.removeItem('preview.classroom.oop.announced');
            sessionStorage.removeItem('managed-paper-'+paper);
        } finally {
            location.replace('https://chasulu.github.io/ds-practice-room/dual/oop-platform.html');
        }
    }
    async function verify() {
        if(document.hidden||leaving)return;
        clearTimeout(timer);
        const current=++generation;
        try {
            const response=await fetch(endpoint,{cache:'no-store'});
            if(current!==generation||leaving)return;
            if([401,403,404].includes(response.status)){leave();return;}
            if(!response.ok)throw Error();
            if(!document.hidden)root.removeAttribute('data-class-cover');
        } catch {
            if(current!==generation||leaving)return;
            cover('正在等待班级后台确认身份…');
            timer=setTimeout(verify,1800);
        }
    }
    function resume(){cover();verify();}
    window.addEventListener('storage',event=>{
        if(event.key==='preview.classroom.switch')leave();
    });
    window.addEventListener('pagehide',()=>cover());
    window.addEventListener('blur',()=>cover());
    document.addEventListener('visibilitychange',()=>document.hidden?cover():resume());
    window.addEventListener('focus',resume);
    window.addEventListener('pageshow',resume);
    window.addEventListener('online',verify);
    setInterval(()=>{if(!document.hidden&&document.hasFocus())verify();},5000);
    verify();
})();
