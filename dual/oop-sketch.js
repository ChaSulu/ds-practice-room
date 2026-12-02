(() => {
    'use strict';
    function open(dialog,save) {
        const content=dialog.querySelector('.e-media-content');
        dialog.style.width='min(660px, 94vw)';
        const status=content.querySelector('.e-media-status');
        content.replaceChildren(status);
        status.textContent='用鼠标或触屏绘制，保存后会附在这道题下方。';
        content.insertAdjacentHTML('beforeend',
            '<canvas width="960" height="480" aria-label="手绘答题区" style="width:100%;height:auto;display:block;border:1px solid #bdcbd9;border-radius:4px;touch-action:none;cursor:crosshair"></canvas>'+
            '<div class="e-media-actions"><button type="button" data-undo>撤销一笔</button><button type="button" data-save>保存手绘</button></div>');
        const canvas=content.querySelector('canvas'),ctx=canvas.getContext('2d');
        const undo=content.querySelector('[data-undo]'),done=content.querySelector('[data-save]');
        const strokes=[];let active=null;
        function point(e) {
            const rect=canvas.getBoundingClientRect();
            return [(e.clientX-rect.left)*canvas.width/rect.width,(e.clientY-rect.top)*canvas.height/rect.height];
        }
        function redraw() {
            ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
            ctx.lineCap='round';ctx.lineJoin='round';ctx.lineWidth=3;ctx.strokeStyle=ctx.fillStyle='#244363';
            for (const stroke of strokes) {
                const [x,y]=stroke[0];ctx.beginPath();
                if(stroke.length===1){ctx.arc(x,y,1.5,0,2*Math.PI);ctx.fill();continue;}
                ctx.moveTo(x,y);for(const [px,py] of stroke.slice(1))ctx.lineTo(px,py);ctx.stroke();
            }
            undo.disabled=done.disabled=!strokes.length;
        }
        canvas.onpointerdown=e=>{
            if (active!==null || e.button!==0) return;
            active=e.pointerId;canvas.setPointerCapture(active);strokes.push([point(e)]);redraw();
        };
        canvas.onpointermove=e=>{
            if(e.pointerId!==active)return;
            strokes.at(-1).push(point(e));redraw();
        };
        canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=()=>{active=null;};
        undo.onclick=()=>{strokes.pop();redraw();};
        done.onclick=()=>{
            done.disabled=true;
            canvas.toBlob(blob=>{if(blob)save(blob,'手绘作答.png');else done.disabled=false;},'image/png');
        };
        dialog.showModal();redraw();
    }
    window.OOPSketch={open};
})();
