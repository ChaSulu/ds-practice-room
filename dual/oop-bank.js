/* The paper code stores one-based original question numbers in answering order. */
(() => {
  'use strict';

  const escape = value => String(value ?? '').replace(/[&<>"']/g, ch => ({
    '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
  })[ch]);
  const numberLabel = index => 'P' + String(index + 1).padStart(2,'0');
  const encode = indices => indices.map(i => i + 1).join('.');
  let active;

  function decode(code, total) {
    if (typeof code !== 'string' || !/^[1-9]\d*(?:\.[1-9]\d*)*$/.test(code)) return null;
    const indices = code.split('.').map(n => Number(n) - 1);
    if (!indices.length || indices.length > total || indices.some(n => !Number.isSafeInteger(n) || n >= total)) return null;
    return new Set(indices).size === indices.length ? indices : null;
  }

  function shareURL(indices) {
    const url = new URL(location.href);
    url.searchParams.set('entry','direct');
    url.searchParams.set('mode','practice');
    url.searchParams.set('set',encode(indices));
    url.searchParams.delete('view');
    url.searchParams.delete('name');
    url.searchParams.delete('from');
    url.searchParams.delete('source');
    return url.href;
  }

  function textBody(text) {
    return String(text ?? '').split(/(?:~{3}|\x60{3})(?:python|text)?[ \t]*\r?\n?|(?:~{3}|\x60{3})/i).map((part,i) =>
      i % 2 ? '<pre><code>'+escape(part.replace(/\n$/, ''))+'</code></pre>' :
        '<span class="ob-lines">'+escape(part.trim())+'</span>'
    ).join('');
  }

  function reference(q) {
    switch (q.section) {
      case 0:
      case 2: return escape(String.fromCharCode(65+q.answer)+'　'+q.options[q.answer]);
      case 1: return q.answer.map((variants,k) => '第 '+(k+1)+' 空　'+variants.map(escape).join(' 或 ')).join('<br>');
      case 4: return '<pre><code>'+escape(q.answer)+'</code></pre>';
      default: return textBody(q.answer);
    }
  }

  function shuffled(list) {
    const copy = list.slice();
    for (let i=copy.length-1;i>0;i--) {
      const j = Math.floor(Math.random()*(i+1));
      [copy[i],copy[j]] = [copy[j],copy[i]];
    }
    return copy;
  }

  function drawPaper(bank, section, count) {
    const groups = new Map();
    bank.forEach((q,i) => {
      if (section!=='' && q.section!==Number(section)) return;
      if (!groups.has(q.section)) groups.set(q.section,[]);
      groups.get(q.section).push(i);
    });
    const pools = shuffled([...groups.values()].map(shuffled));
    const picked = [];
    // Take one from each type per round so a mixed set covers as many types as its length permits.
    while (picked.length < count) {
      for (const pool of pools) {
        if (pool.length) picked.push(pool.pop());
        if (picked.length===count) break;
      }
    }
    return shuffled(picked);
  }

  function installStyles() {
    if (document.getElementById('oop-bank-style')) return;
    const style = document.createElement('style');
    style.id = 'oop-bank-style';
    style.textContent = [
      '.ob-dialog{width:min(790px,calc(100vw - 28px));max-width:none;max-height:min(85dvh,820px);padding:0;border:0;border-radius:8px;background:#fff;color:#2a3949;font:14px/1.6 "Microsoft YaHei",sans-serif;box-shadow:0 12px 52px #192f4a36}',
      '.ob-dialog::backdrop{background:#23334966}.ob-shell{display:flex;flex-direction:column;max-height:min(85dvh,820px)}',
      '.ob-head,.ob-tabs,.ob-footer,.ob-controls,.ob-actions,.ob-qhead,.ob-share-buttons{display:flex;align-items:center;gap:10px}.ob-head,.ob-footer{justify-content:space-between}',
      '.ob-head{padding:16px 22px;border-bottom:1px solid #e4e9ee}.ob-head h2{margin:0;color:#22384c;font-size:19px}.ob-close{font-size:22px!important;color:#53677b!important}',
      '.ob-tabs{flex-wrap:wrap;padding:10px 20px;gap:4px;border-bottom:1px solid #e4e9ee;background:#fafcfe}.ob-body{padding:16px 22px;overflow:auto;min-height:0}.ob-footer{flex-wrap:wrap;border-top:1px solid #e4e9ee;padding:10px 22px}',
      '.ob-dialog button{font:inherit;line-height:1.35;cursor:pointer;border-radius:5px;padding:6px 12px;border:1px solid #c5d3df;color:#375570;background:#fff}.ob-dialog button:hover{border-color:#799dbb;background:#edf5fc}.ob-dialog button:disabled{opacity:.48;cursor:default}',
      '.ob-dialog .ob-link,.ob-dialog .ob-close,.ob-tabs button{border:0;background:transparent}.ob-tabs [aria-pressed=true]{color:#205986;background:#e7f0fa;font-weight:650}.ob-dialog .ob-primary{color:#fff;background:#327acc;border-color:#327acc}.ob-dialog .ob-primary:hover{background:#276bb8}',
      '.ob-dialog input:not([type=checkbox]),.ob-dialog select{min-height:35px;border:1px solid #c5d3df;border-radius:5px;padding:6px 9px;color:#253b4c;background:white;font:inherit;box-sizing:border-box}.ob-dialog input[type=checkbox]{accent-color:#327acc;width:16px;height:16px;margin:0}',
      '.ob-controls,.ob-actions,.ob-share-buttons{flex-wrap:wrap}.ob-actions{margin:12px 0}.ob-controls label,.ob-field{display:grid;gap:4px;color:#536577}.ob-search{flex:1;min-width:125px}.ob-search input,.ob-field input{width:100%}.ob-count input{width:85px}',
      '.ob-info,.ob-note,.ob-muted{color:#657789}.ob-info,.ob-note{margin:9px 0}.ob-empty{margin:15px 0;padding:16px;background:#f4f7fa;color:#546b80;border-radius:4px}',
      '.ob-card{border-top:1px solid #e0e7ec;padding:13px 0}.ob-qhead{justify-content:space-between;margin-bottom:7px}.ob-qhead label{display:flex;align-items:center;gap:9px;color:#526a80}.ob-qhead button{white-space:nowrap}',
      '.ob-lines,.ob-prompt,.ob-ref{white-space:pre-wrap;overflow-wrap:anywhere}.ob-dialog pre{max-width:100%;overflow:auto;white-space:pre;padding:9px 11px;background:#f3f6f9;border-radius:4px;font:13px/1.55 Consolas,monospace;color:#243e51;margin:7px 0}',
      '.ob-opts{list-style:none;display:grid;gap:3px;margin:8px 0;padding:0}.ob-opts li{white-space:pre-wrap;overflow-wrap:anywhere}.ob-opts b{color:#566a7e;font-weight:600;margin-right:6px}',
      '.ob-card details{margin-top:8px}.ob-card summary{color:#2c6590;cursor:pointer}.ob-ref{background:#f5f8fb;padding:10px 12px;margin:7px 0;border-radius:4px}.ob-ref h4{font-size:13px;margin:0 0 3px;color:#576b80}.ob-ref h4:not(:first-child){margin-top:8px}',
      '.ob-section{border:1px solid #dce5ed;border-radius:6px;padding:14px;margin:14px 0}.ob-section h3{font-size:16px;margin:0 0 8px}.ob-order{margin:6px 0;color:#61778a;overflow-wrap:anywhere}.ob-dialog .ob-open{display:block;margin-top:10px}',
      '.ob-share{display:grid;gap:10px}.ob-share-buttons{margin-top:5px}.ob-share .ob-note,.ob-section .ob-note{margin:4px 0}.ob-error{color:#a13838;margin:8px 0}.ob-dialog [hidden]{display:none!important}',
      '@media(max-width:560px){.ob-dialog{width:calc(100vw - 14px);max-height:94dvh}.ob-shell{max-height:94dvh}.ob-body,.ob-head,.ob-tabs,.ob-footer{padding-left:13px;padding-right:13px}.ob-controls{gap:7px}.ob-actions{gap:5px}.ob-actions button,.ob-footer button{padding:6px 8px}}'
    ].join('\n');
    document.head.append(style);
  }

  function createDialog(title, onClose) {
    installStyles();
    if (active) active.close();
    const dialog = document.createElement('dialog');
    dialog.className = 'ob-dialog';
    dialog.setAttribute('aria-label',title);
    dialog.innerHTML = '<div class="ob-shell"><header class="ob-head"><h2>'+escape(title)+'</h2>'+
      '<button type="button" class="ob-close" aria-label="关闭窗口">×</button></header>'+
      '<nav class="ob-tabs" aria-label="题库功能" hidden></nav><div class="ob-body"></div><div class="ob-footer" hidden></div></div>';
    dialog.querySelector('.ob-close').onclick = () => dialog.close();
    dialog.addEventListener('close',() => {
      dialog.remove();
      if (active===dialog) active = null;
      onClose?.();
    }, {once:true});
    document.body.append(dialog);
    dialog.showModal();
    active = dialog;
    return dialog;
  }

  function button(label, op, cls='') {
    return '<button type="button" data-ob="'+op+'" class="'+cls+'">'+escape(label)+'</button>';
  }

  function option(value,label) {
    return '<option value="'+escape(value)+'">'+escape(label)+'</option>';
  }

  function selectionSummary(indices, bank) {
    const points = indices.reduce((sum,i) => sum+bank[i].points,0);
    return indices.length+' 题，'+points+' 分';
  }

  function renderShare(container, indices) {
    const code = encode(indices);
    container.innerHTML = '<div class="ob-share"><label class="ob-field"><span class="ob-code-label">同卷码</span><input class="ob-code" readonly value="'+escape(code)+'"></label>'+
      '<div class="ob-share-buttons">'+button('复制同卷码','copy-code')+button('复制本机链接','copy-link')+'</div>'+
      '<p class="ob-note" role="status">换设备时，可在同版本题库的「练同一套」中输入同卷码。</p></div>';
    const box = container.querySelector('.ob-code');
    const label = container.querySelector('.ob-code-label');
    const status = container.querySelector('[role=status]');
    const copy = async link => {
      const value = link ? shareURL(indices) : code;
      label.textContent = link ? '本机链接' : '同卷码';
      box.value = value;
      try {
        await navigator.clipboard.writeText(value);
        status.textContent = link ? '本机链接已复制。' : '同卷码已复制。';
      } catch {
        box.focus();
        box.select();
        status.textContent = '内容已选中，可按 Ctrl+C 或使用系统复制。';
      }
    };
    container.querySelector('[data-ob=copy-code]').onclick = () => copy(false);
    container.querySelector('[data-ob=copy-link]').onclick = () => copy(true);
  }

  function showShare(indices, label='分享题集') {
    const dialog = createDialog(label || '分享题集');
    renderShare(dialog.querySelector('.ob-body'),indices);
  }

  function showOrder(container, indices, bank, label, launch) {
    container.innerHTML = '<div class="ob-section"><h3>'+escape(label)+'</h3><div>'+selectionSummary(indices,bank)+'</div>'+
      '<p class="ob-order">题库编号　'+indices.map(numberLabel).join(' · ')+'</p><div class="ob-share-box"></div>'+
      button('开始练习','launch','ob-primary ob-open')+'</div>';
    renderShare(container.querySelector('.ob-share-box'),indices);
    container.querySelector('[data-ob=launch]').onclick = () => launch(indices,label);
  }

  function open({bank,sections,papers=[],startSet,close,tab='catalog'}) {
    let starting = false;
    const dialog = createDialog('题库与抽练',() => { if (!starting) close?.(); });
    const body = dialog.querySelector('.ob-body');
    const tabs = dialog.querySelector('.ob-tabs');
    const footer = dialog.querySelector('.ob-footer');
    const picks = new Set();
    const search = {text:'', section:'', paper:''};
    const tabsDef = [['catalog','题库浏览'],['build','抽题组卷'],['share','练同一套']];
    const typeOpts = option('','全部题型') + sections.map((label,i) => option(i,label)).join('');
    tabs.hidden=false;
    tabs.innerHTML=tabsDef.map(([id,label])=>button(label,id)).join('');
    const everything = bank.map((_,i) => i);
    function launch(indices,label) {
      starting=true;
      dialog.close();
      startSet(indices.slice(),label);
    }
    function switchTab(id) {
      tabs.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.ob===id)));
      body.scrollTop=0;
      footer.hidden=true;
      if (id==='build') builder();
      else if (id==='share') paste();
      else catalog();
    }
    tabs.onclick=e=>{const b=e.target.closest('[data-ob]');if(b)switchTab(b.dataset.ob);};

    function catalog() {
      body.innerHTML = '<div class="ob-controls"><label class="ob-search">搜索题目<input type="search" placeholder="题号、题干或选项" value="'+escape(search.text)+'"></label>'+
        '<label>题型<select data-section>'+typeOpts+'</select></label>'+
        (papers.length>1?'<label>试卷<select data-paper>'+option('','全部试卷')+papers.map((p,i)=>option(i,p.title)).join('')+'</select></label>':'')+'</div>'+
        '<div class="ob-actions">'+button('展开全部解析','expand')+button('勾选筛选结果','select')+button('练筛选结果','filtered')+'</div>'+
        '<p class="ob-info" aria-live="polite"></p><div class="ob-list"></div>';
      const list=body.querySelector('.ob-list');
      const section=body.querySelector('[data-section]'),paper=body.querySelector('[data-paper]');
      const query=body.querySelector('input[type=search]');
      const found=body.querySelector('.ob-info');
      const expand=body.querySelector('[data-ob=expand]');
      const all=body.querySelector('[data-ob=select]');
      const filtered=body.querySelector('[data-ob=filtered]');
      section.value=search.section;
      if(paper) paper.value=search.paper;
      let matches=[];
      footer.hidden=false;
      footer.innerHTML='<span class="ob-count-selected" aria-live="polite"></span><div class="ob-controls">'+button('清空勾选','clear','ob-link')+button('练所选题','selected','ob-primary')+'</div>';
      function updatePicked() {
        footer.querySelector('.ob-count-selected').textContent='已选 '+selectionSummary([...picks],bank);
        footer.querySelector('[data-ob=selected]').disabled=!picks.size;
        footer.querySelector('[data-ob=clear]').disabled=!picks.size;
        all.textContent=matches.length && matches.every(i=>picks.has(i))?'取消勾选筛选结果':'勾选筛选结果';
      }
      function card(i) {
        const q=bank[i];
        const meta=numberLabel(i)+'　'+sections[q.section]+' · '+q.points+' 分';
        const options=q.options?'<ul class="ob-opts">'+q.options.map((s,j)=>'<li><b>'+String.fromCharCode(65+j)+'.</b>'+escape(s)+'</li>').join('')+'</ul>':'';
        return '<article class="ob-card" data-index="'+i+'"><div class="ob-qhead"><label><input type="checkbox" '+(picks.has(i)?'checked':'')+'>'+
          escape(meta)+'</label>'+button('练此题','single','ob-link')+'</div><div class="ob-prompt">'+textBody(q.prompt)+'</div>'+options+
          '<details><summary>答案与解析</summary><div class="ob-ref"><h4>参考答案</h4>'+reference(q)+
          (q.explanation?'<h4>解析</h4>'+escape(q.explanation):'')+'</div></details></article>';
      }
      function updateExpand() {
        const details=[...list.querySelectorAll('details')];
        const verb=details.length&&details.every(d=>d.open)?'收起':'展开';
        expand.textContent=verb+(search.text||search.section!==''||search.paper!==''?'筛选结果解析':'全部解析');
      }
      function update() {
        search.text=query.value;
        search.section=section.value;
        search.paper=paper?.value || '';
        const terms=query.value.trim().normalize('NFKC').toLowerCase().split(/\s+/).filter(Boolean);
        const scoped=search.paper===''?everything:papers[Number(search.paper)].order;
        matches=scoped.filter(i=>{
          const q=bank[i];
          if(section.value!=='' && q.section!==Number(section.value))return false;
          const corpus=[numberLabel(i),'第'+(i+1)+'题',sections[q.section],q.prompt,...(q.options||[])].join(' ').normalize('NFKC').toLowerCase();
          return terms.every(term=>corpus.includes(term));
        });
        found.textContent='显示 '+matches.length+' / '+bank.length+' 题';
        list.innerHTML=matches.length?matches.map(card).join(''):'<p class="ob-empty">没有找到符合条件的试题。</p>';
        expand.disabled=all.disabled=filtered.disabled=!matches.length;
        updatePicked();updateExpand();
      }
      list.addEventListener('toggle',updateExpand,true);
      list.onchange=e=>{
        if(!e.target.matches('input[type=checkbox]'))return;
        const index=Number(e.target.closest('[data-index]').dataset.index);
        if(e.target.checked)picks.add(index);else picks.delete(index);
        updatePicked();
      };
      list.onclick=e=>{
        const b=e.target.closest('[data-ob=single]');
        if(b){const i=Number(b.closest('[data-index]').dataset.index);launch([i],numberLabel(i)+' 单题练习');}
      };
      expand.onclick=()=>{
        const details=[...list.querySelectorAll('details')];
        const open=details.some(d=>!d.open);
        details.forEach(d=>{d.open=open;});updateExpand();
      };
      all.onclick=()=>{
        const adding=matches.some(i=>!picks.has(i));
        matches.forEach(i=>{if(adding)picks.add(i);else picks.delete(i);});
        list.querySelectorAll('input[type=checkbox]').forEach(el=>{el.checked=adding;});updatePicked();
      };
      filtered.onclick=()=>launch(matches,section.value!==''?sections[Number(section.value)]+'专项练习':'题库定向练习');
      footer.querySelector('[data-ob=clear]').onclick=()=>{picks.clear();list.querySelectorAll('input:checked').forEach(el=>{el.checked=false;});updatePicked();};
      footer.querySelector('[data-ob=selected]').onclick=()=>launch(everything.filter(i=>picks.has(i)),'自选题练习');
      query.oninput=section.onchange=update;
      if(paper) paper.onchange=update;
      update();
    }

    function builder() {
      body.innerHTML='<form class="ob-controls"><label>抽取范围<select>'+option('','混合题型')+
        sections.map((label,i)=>option(i,label)).join('')+'</select></label><label class="ob-count">抽题数量<input type="number" min="1" step="1" required></label>'+
        '<button type="submit" class="ob-primary">随机组卷</button></form><p class="ob-note"></p><div class="ob-drawn"></div>';
      const select=body.querySelector('select');
      const input=body.querySelector('input');
      const out=body.querySelector('.ob-drawn');
      function scope() {
        const maximum=bank.filter(q=>select.value===''||q.section===Number(select.value)).length;
        input.max=String(maximum);input.value=String(Math.min(maximum,Number(input.value)||12));
        body.querySelector('.ob-note').textContent='本范围共 '+maximum+' 题，每套题内不重复。';
        out.replaceChildren();
      }
      select.onchange=scope;input.oninput=()=>out.replaceChildren();scope();
      body.querySelector('form').onsubmit=e=>{
        e.preventDefault();
        const indices=drawPaper(bank,select.value,input.valueAsNumber);
        const label=select.value===''?'混合抽练':sections[Number(select.value)]+'专项练习';
        showOrder(out,indices,bank,label,launch);
      };
    }

    function paste() {
      body.innerHTML='<form><label class="ob-field">同卷链接或同卷码<input autocomplete="off" placeholder="例如 1.13.4" required></label>'+
        '<div class="ob-actions"><button type="submit" class="ob-primary">读取题集</button></div></form>'+
        '<p class="ob-error" role="status"></p><div class="ob-imported"></div>';
      const input=body.querySelector('input');
      const message=body.querySelector('.ob-error');
      const preview=body.querySelector('.ob-imported');
      input.oninput=()=>{message.textContent='';preview.replaceChildren();};
      body.querySelector('form').onsubmit=e=>{
        e.preventDefault();
        let code=input.value.trim();
        if (/^(?:https?:|file:|[./?])/.test(code)) {
          try{code=new URL(code,location.href).searchParams.get('set')||'';}
          catch{code='';}
        }
        const indices=decode(code,bank.length);
        if(!indices){preview.replaceChildren();message.textContent='同卷码无效。请用点号连接 1 至 '+bank.length+' 的题号，每个题号只出现一次。';return;}
        message.textContent='';
        showOrder(preview,indices,bank,'同卷练习',launch);
      };
    }
    switchTab(tabsDef.some(([id])=>id===tab)?tab:'catalog');
  }
  function guide({bank,sections,papers,selected,startSet,openPaper}) {
    const dialog=createDialog('本卷答案与解析');
    const body=dialog.querySelector('.ob-body');
    body.innerHTML='<div class="ob-controls"><label>试卷<select data-paper></select></label><label>题型<select data-section></select></label></div><div data-content></div>';
    const paperSelect=body.querySelector('[data-paper]'),typeSelect=body.querySelector('[data-section]');
    papers.forEach((paper,i)=>paperSelect.add(new Option(paper.title+' · '+paper.order.length+' 题',i)));
    paperSelect.value=String(selected);
    const footer=dialog.querySelector('.ob-footer');
    footer.hidden=false;
    footer.innerHTML='<a data-fullpdf download>下载原卷解析 PDF</a>'+button('打印 / 存为 PDF','print')+button('练习所选题目','practice','ob-primary');
    const fullPdf=footer.querySelector('[data-fullpdf]');
    fullPdf.href=new URL((location.protocol==='file:'?'./':'./')+'程序设计模拟卷（题目·答案·解析）.pdf',location.href).href;
    const sheet=body.querySelector('[data-content]');
    const paper=()=>papers[Number(paperSelect.value)];
    const visible=()=>paper().order.filter(i=>typeSelect.value==='' || bank[i].section===Number(typeSelect.value));
    function renderSheet() {
      fullPdf.hidden=Number(paperSelect.value)!==0 || typeSelect.value!=='';
      const chosen=new Set(visible());
      sheet.innerHTML=paper().order.map((i,k)=>{
        if (!chosen.has(i)) return '';
        const q=bank[i];
        const opts=(q.options||[]).map((s,n)=>'<div>'+String.fromCharCode(65+n)+'．'+escape(s)+'</div>').join('');
        return '<article class="ob-section"><h3>第 '+(k+1)+' 题 · '+escape(sections[q.section])+' · '+q.points+' 分</h3><div>'+textBody(q.prompt)+'</div>'+opts+
          '<h4>参考答案</h4><div>'+reference(q)+'</div><h4>解析</h4><div>'+textBody(q.explanation)+'</div></article>';
      }).join('');
    }
    function changePaper() {
      typeSelect.replaceChildren(new Option('全部题型',''));
      sections.forEach((s,k)=>{if(paper().order.some(i=>bank[i].section===k)) typeSelect.add(new Option(s,k));});
      renderSheet();
    }
    paperSelect.onchange=changePaper;typeSelect.onchange=renderSheet;changePaper();
    footer.querySelector('[data-ob=practice]').onclick=()=>{
      if(paper().id && typeSelect.value===''){const id=paper().id;dialog.close();openPaper(id);return;}
      const label=paper().title+(typeSelect.value===''?'':' · '+sections[Number(typeSelect.value)]);
      const order=visible();dialog.close();startSet(order,label);
    };
    footer.querySelector('[data-ob=print]').onclick=()=>{
      const frame=document.createElement('iframe');
      frame.style.cssText='position:fixed;left:-10000px;width:800px;height:600px;border:0';
      frame.title='打印试卷';document.body.append(frame);
      const doc=frame.contentDocument;
      doc.open();doc.write('<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>'+escape(paper().title)+' · 题目答案解析</title><style>@page{size:A4;margin:15mm}body{font:11pt/1.65 "Microsoft YaHei",sans-serif;color:#172c3c}h1{font-size:19pt}h3,h4{break-after:avoid;margin:12pt 0 4pt}article{padding-bottom:10pt;border-bottom:1px solid #bbb}pre,.ob-lines{white-space:pre-wrap;overflow-wrap:anywhere}pre{font:9.5pt/1.5 Consolas,monospace}</style><h1>'+escape(paper().title)+'</h1><p>'+escape(typeSelect.selectedOptions[0].text)+' · '+visible().length+' 题</p>'+sheet.innerHTML+'</html>');doc.close();
      frame.contentWindow.addEventListener('afterprint',()=>setTimeout(()=>frame.remove(),0),{once:true});
      frame.contentWindow.focus();frame.contentWindow.print();
    };
  }
  window.OOPBank={open,decode,encode,shareURL,showShare,guide};
})();
