(() => {
  'use strict';

  const DEFAULT_SECTIONS = ['单选题', '填空题', '判断题', '简答题', '编程题'];
  const MODES = { exam: '全真模拟考', practice: '自由练习', bank: '题库抽练' };
  const TABS = { records: '练习记录', submissions:'我的提交', mistakes: '错题本', stats: '题型统计', ranking: '本机同卷排名' };
  const date = value => new Date(value).toLocaleString('zh-CN', { hour12: false });
  const number = value => String(+value.toFixed(2));
  const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);
  let database;
  let writes = Promise.resolve();
  let activeDialog;

  function db() {
    if (!database) database = new Promise((resolve, reject) => {
      const request = indexedDB.open(oopStorageKey('oop-personal-workbook-v1'), 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore('papers', { keyPath: 'id' });
        request.result.createObjectStore('media');
      };
      request.onsuccess = () => {
        const connection = request.result;
        connection.onversionchange = () => { connection.close(); database = null; };
        resolve(connection);
      };
      request.onerror = () => reject(request.error);
    }).catch(error => { database = null; throw error; });
    return database;
  }

  async function read(store, operation) {
    const connection = await db();
    return new Promise((resolve, reject) => {
      const request = operation(connection.transaction(store).objectStore(store));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  function hasResponse(value, media) {
    if (media.length || typeof value === 'number') return true;
    return Array.isArray(value) ? value.some(word => String(word).trim()) : Boolean(String(value ?? '').trim());
  }

  function snapshot({ id, label, mode, bank, indices, state, scores }) {
    return {
      id: String(id), label, mode, started: state.openedAt, submitted: state.submitted,
      items: bank.map((question, i) => {
        const value = state.answers[i];
        const media = state.mediaRefs?.[i] || [];
        const rich = state.richAnswers?.[i];
        return {
          sourceIndex: indices[i], section: question.section, points: question.points, stem: question.prompt,
          options: question.options, key: question.answer, explanation: question.explanation,
          value: Array.isArray(value) ? [...value] : value, rich: rich?.text === value ? rich.html : undefined,
          score: Number.isFinite(scores[i]) ? scores[i] : null, flagged: Boolean(state.flagged?.[i]),
          verdict:typeof value==='string' && state.verdicts?.[i]?.source===value.replaceAll('\u00a0',' ') ? state.verdicts[i] : undefined,
          media: media.map(({ key, name, kind }) => ({ key, name, kind })),
          answered: hasResponse(value, media)
        };
      })
    };
  }

  async function archive(record, readMedia) {
    const blobs = new Map();
    for (const file of record.items.flatMap(item => item.media)) {
      if (blobs.has(file.key) || await read('media', store => store.getKey(file.key)) !== undefined) continue;
      let blob;
      if (readMedia) blob = await readMedia(file.key);
      else if (typeof mediaTransaction === 'function') {
        blob = (await mediaTransaction('readonly', store => store.get(file.key)))?.blob;
      }
      if (blob instanceof Blob) blobs.set(file.key, blob);
    }
    const connection = await db();
    await new Promise((resolve, reject) => {
      const tx = connection.transaction(['papers', 'media'], 'readwrite');
      for (const [key, blob] of blobs) tx.objectStore('media').put(blob, key);
      tx.objectStore('papers').put(record);
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error || Error('练习记录未能保存'));
    });
  }

  function save(input) {
    if (!input.state.submitted) return Promise.resolve();
    const record = snapshot(input);
    const operation = writes.then(() => archive(record, input.readMedia));
    writes = operation.catch(() => {});
    return operation;
  }

  function summary(record) {
    let earned = 0, maximum = 0, gradedMax = 0, pending = 0;
    for (const item of record.items) {
      maximum += item.points;
      if (item.score === null) pending++;
      else { earned += item.score; gradedMax += item.points; }
    }
    return { earned, maximum, gradedMax, pending };
  }

  function scoreText(record) {
    const s = summary(record);
    return s.pending ? '已评 ' + number(s.earned) + ' / ' + number(s.gradedMax) + ' 分 · ' + s.pending + ' 题待自评'
      : number(s.earned) + ' / ' + number(s.maximum) + ' 分';
  }

  function duration(record) {
    if (!record.started) return '—';
    const sec = Math.max(0, Math.floor((record.submitted - record.started) / 1000));
    return Math.floor(sec / 60) + ' 分 ' + sec % 60 + ' 秒';
  }

  function itemStatus(item) {
    if (item.score === null) return item.section===4?'待评分':'待自评';
    if (!item.answered) return '未作答';
    if (item.score >= item.points) return '满分';
    return item.score > 0 ? '部分得分' : '未得分';
  }

  function answerText(item, value) {
    if (item.options && typeof value === 'number') {
      return String.fromCharCode(65 + value) + '．' + item.options[value];
    }
    if (Array.isArray(value)) return value.map((part, i) =>
      '第 ' + (i + 1) + ' 空　' + (Array.isArray(part) ? part.join(' / ') : part || '未填')).join('\n');
    return String(value ?? '').trim() || '未作答';
  }

  function modeLabel(record) { return MODES[record.mode] || record.mode || '练习'; }
  function title(record) { return record.label || modeLabel(record); }

  // The latest graded response determines whether a question still needs review.
  function mistakes(records) {
    const latest = new Map();
    for (const record of records) for (const item of record.items) {
      if (!item.answered || item.score === null || latest.has(item.sourceIndex)) continue;
      latest.set(item.sourceIndex, { record, item });
    }
    return [...latest.values()].filter(({ item }) => item.score < item.points);
  }

  const style = `
    dialog.oop-log{width:min(860px,94vw);max-width:94vw;max-height:89vh;padding:0;border:1px solid #d5dfe8;border-radius:8px;background:white;color:#26374a;text-align:left;font:14px/1.55 "Microsoft YaHei",sans-serif;box-shadow:0 14px 56px #26394a38}
    dialog.oop-log::backdrop{background:#22364a64}.ool-shell{display:flex;flex-direction:column;max-height:88vh}
    .ool-head,.ool-tools,.ool-row,.ool-filter{display:flex;align-items:center;gap:10px}
    .ool-head,.ool-row{justify-content:space-between}.ool-head{padding:14px 20px;border-bottom:1px solid #e0e6ec}
    .ool-head h2{font-size:18px;margin:0;color:#253b53}.oop-log button,.oop-log select{font:inherit}
    .oop-log button{padding:5px 11px;border-radius:5px;background:white;color:#295d88;border:1px solid #cad7e2;cursor:pointer}
    .oop-log button:hover{background:#f0f5fa}.oop-log button:focus-visible,.oop-log select:focus-visible,.oop-log summary:focus-visible{outline:2px solid #4388c5;outline-offset:2px}
    .ool-head button{border:0;font-size:20px;line-height:1}.ool-nav{display:flex;gap:4px;flex-wrap:wrap;padding:9px 16px;border-bottom:1px solid #e0e6ec}
    .ool-nav button{border:0;color:#597086}.ool-nav button[aria-current=page]{font-weight:650;background:#eaf2fa;color:#245c8b}
    .ool-body{overflow:auto;padding:16px 20px;min-height:150px;overflow-wrap:anywhere}.ool-body h3{margin:8px 0;font-size:17px}.ool-body p{margin:5px 0}
    .ool-row{padding:12px 0;border-bottom:1px solid #e7ecf0}.ool-row h4{font-size:15px;margin:0}.ool-row button{flex:none}
    .ool-muted,.ool-row small{color:#52687b}.ool-hint{background:#f3f6f9;padding:9px 12px;border-radius:5px;color:#455d72}
    .ool-filter,.ool-tools{flex-wrap:wrap;margin:4px 0 12px}.ool-filter select{max-width:100%;padding:5px;border:1px solid #cbd7e0;border-radius:4px}
    .oop-log .ool-primary{background:#367cba;color:white;border-color:#367cba}.oop-log .ool-primary:hover{background:#2a689e}
    .ool-empty{padding:26px 0;color:#5c6d7d}.ool-note{padding:10px 0}.ool-tablewrap{overflow:auto}
    .ool-table{width:100%;border-collapse:collapse;margin:10px 0;text-align:left;white-space:nowrap}.ool-table th,.ool-table td{padding:7px 9px;border-bottom:1px solid #e0e6ed}.ool-table th{background:#f4f7fa;font-weight:600}
    .ool-q{padding:10px 0;border-bottom:1px solid #e1e7ec}.ool-q summary{cursor:pointer;color:#335674}.ool-text{white-space:pre-wrap;overflow-wrap:anywhere;margin:5px 0}
    .ool-answer{white-space:pre-wrap;overflow-wrap:anywhere;background:#f3f6f9;border-radius:5px;font:inherit;padding:8px 10px;margin:5px 0}.ool-q h4{font-size:14px;margin:10px 0 5px}
    .ool-files{display:flex;flex-wrap:wrap;gap:8px;margin:5px 0}.ool-files img,.ool-files audio{max-width:100%;max-height:240px}.ool-rich table{border-collapse:collapse}.ool-rich td,.ool-rich th{border:1px solid #ced7de;padding:3px}
    @media(max-width:560px){.ool-body,.ool-head{padding:12px}.ool-nav{padding:8px}.ool-nav button{padding:5px 7px}.ool-row{align-items:flex-start}.ool-table th,.ool-table td{padding:6px}.ool-filter select{width:100%}}
  `;

  async function open(config) {
    activeDialog?.close();
    if (!document.querySelector('#oop-log-style')) {
      const sheet = document.createElement('style');
      sheet.id = 'oop-log-style'; sheet.textContent = style; document.head.append(sheet);
    }
    const dialog = document.createElement('dialog');
    dialog.className = 'oop-log';
    dialog.setAttribute('aria-label', '个人练习工作台');
    dialog.innerHTML = '<div class="ool-shell"><header class="ool-head"><h2>个人练习工作台</h2><button type="button" data-op="close" aria-label="关闭工作台">×</button></header>' +
      '<nav class="ool-nav" aria-label="练习记录导航"></nav><section class="ool-body"><p role="status">正在读取练习记录…</p></section></div>';
    document.body.append(dialog); activeDialog = dialog;
    const body = dialog.querySelector('.ool-body'), nav = dialog.querySelector('nav');
    const urls = new Set();
    const sections = config.sections || DEFAULT_SECTIONS;
    let tab = ({ history: 'records', wrong: 'mistakes' })[config.tab] || config.tab || 'records';
    if (!Object.hasOwn(TABS, tab)) tab = 'records';
    let records = [], detail = null, groupKey = '', sectionFilter = '', detailFilter = 'all';
    let runs=[];
    let wrong = [], groups = new Map();
    const revoke = () => { for (const url of urls) URL.revokeObjectURL(url); urls.clear(); };
    dialog.addEventListener('close', () => {
      revoke(); dialog.remove();
      if (activeDialog === dialog) activeDialog = null;
      config.close?.();
    }, { once: true });
    dialog.showModal();
    const button = (op, text, attrs = '') => '<button type="button" data-op="' + op + '" ' + attrs + '>' + escape(text) + '</button>';
    const option = (value, label, selected) => '<option value="' + escape(value) + '"' + (selected ? ' selected' : '') + '>' + escape(label) + '</option>';
    const empty = text => '<p class="ool-empty">' + escape(text) + '</p>';
    const rowButton = r => button('review', '回看答卷', 'data-id="' + escape(r.id) + '"');
    const filteredWrong = () => wrong.filter(({ item }) => sectionFilter === '' || item.section === Number(sectionFilter));
    const paperKey = r => JSON.stringify([r.mode, r.items.map(q => [q.sourceIndex, q.points])]);

    function history() {
      return records.length ? records.map(r => '<article class="ool-row"><div><h4>' + escape(title(r)) + '</h4><small>' +
        escape(date(r.submitted)) + '　·　' + escape(modeLabel(r)) + '　·　' + r.items.length + ' 题　·　用时 ' + duration(r) + '</small><p>' +
        scoreText(r) + '</p></div>' + rowButton(r) + '</article>').join('') : empty('交卷后，这里可以回看每一份答卷。');
    }
    function submissions() {
      const entries=[];
      for (const r of records) {
        const rows=r.items.map((item,index)=>'<tr><td>'+ (index+1) +'</td><td>'+escape(sections[item.section])+'</td><td>'+itemStatus(item)+'</td><td>'+
          (item.score===null?'—':number(item.score))+' / '+number(item.points)+'</td><td>'+button('review','查看作答','data-id="'+escape(r.id)+'" data-index="'+item.sourceIndex+'"')+'</td></tr>').join('');
        entries.push({time:r.submitted,html:'<details class="ool-q"><summary>'+escape(title(r))+' · 整卷交卷 · '+scoreText(r)+'</summary><p>'+escape(date(r.submitted))+'</p>'+
          '<div class="ool-tablewrap"><table class="ool-table"><thead><tr><th>题号</th><th>题型</th><th>结果</th><th>得分</th><th>答卷</th></tr></thead><tbody>'+rows+'</tbody></table></div></details>'});
      }
      for (const run of runs) {
        entries.push({time:run.time,html:'<details class="ool-q"><summary>题库 P'+String(run.index+1).padStart(2,'0')+' · '+escape(run.type)+' · '+escape(run.status)+'</summary><p>'+escape(date(run.time))+'</p><h4>本次代码</h4><pre class="ool-answer">'+escape(run.code)+'</pre><h4>标准输入</h4><pre class="ool-answer">'+escape(run.input||'（空）')+'</pre><h4>结果</h4><pre class="ool-answer">'+escape(run.output||run.status)+'</pre></details>'});
      }
      return entries.length?entries.sort((a,b)=>b.time-a.time).map(e=>e.html).join(''):empty('交卷、运行代码或提交评测后，可以在这里回看。');
    }

    function showMistakes() {
      const visible = filteredWrong();
      return '<p class="ool-hint">按最近一次已作答且已评分的结果整理。重练拿到满分后，该题会从错题本移出。</p>' +
        '<div class="ool-filter"><label>题型 <select data-filter="section">' + option('', '全部题型', sectionFilter === '') +
        sections.map((s, i) => option(i, s, sectionFilter === String(i))).join('') + '</select></label>' +
        (visible.length ? button('retry', '重练这 ' + visible.length + ' 题', 'class="ool-primary"') : '') + '</div>' +
        (visible.length ? visible.map(({ record, item }) => '<article class="ool-row"><div><h4>' + escape(sections[item.section]) +
          ' · 题库 P' + String(item.sourceIndex + 1).padStart(2,'0') + '</h4><p>' + escape(item.stem.split('\n')[0]) +
          '</p><small>' + itemStatus(item) + '　' + number(item.score) + ' / ' + number(item.points) + ' 分</small></div>' +
          button('review', '看这道题', 'data-id="' + escape(record.id) + '" data-index="' + item.sourceIndex + '"') + '</article>').join('')
          : empty('目前这个范围内没有已评分的错题。'));
    }

    function stats() {
      if (!records.length) return empty('交卷后，这里会按题型统计作答情况。');
      const totals = sections.map(() => ({ seen: 0, answered: 0, full: 0, partial: 0, pending: 0, earned: 0, possible: 0 }));
      for (const record of records) for (const item of record.items) {
        const t = totals[item.section]; t.seen++;
        if (!item.answered) continue;
        t.answered++;
        if (item.score === null) { t.pending++; continue; }
        t.earned += item.score; t.possible += item.points;
        if (item.score >= item.points) t.full++;
        else if (item.score > 0) t.partial++;
      }
      return '<p class="ool-hint">按已交卷记录累计。得分率仅统计已作答且已评分的题目，按分值计算。</p>' +
        '<div class="ool-tablewrap"><table class="ool-table"><thead><tr><th>题型</th><th>已答 / 总题次</th><th>满分</th><th>部分得分</th><th>待自评</th><th>得分率</th></tr></thead><tbody>' +
        totals.map((t, i) => '<tr><th scope="row">' + escape(sections[i]) + '</th><td>' + t.answered + ' / ' + t.seen +
          '</td><td>' + t.full + '</td><td>' + t.partial + '</td><td>' + t.pending + '</td><td>' +
          (t.possible ? number(100 * t.earned / t.possible) + '%' : '—') + '</td></tr>').join('') + '</tbody></table></div>';
    }

    function ranking() {
      if (!records.length) return empty('交卷后，这里可以比较同一套题的多次成绩。');
      if (!groups.has(groupKey)) groupKey = groups.keys().next().value;
      const group = groups.get(groupKey);
      const finalScore = r => Number(number(summary(r).earned));
      const complete = group.filter(r => !summary(r).pending).sort((a, b) => finalScore(b) - finalScore(a) || a.submitted - b.submitted);
      const pending = group.filter(r => summary(r).pending);
      let rank = 0, previous;
      const rows = complete.map((r, i) => {
        const score = finalScore(r);
        if (score !== previous) rank = i + 1;
        previous = score;
        return '<tr><td>' + rank + '</td><td>' + escape(date(r.submitted)) + '</td><td>' + number(score) + '</td><td>' + duration(r) + '</td><td>' + rowButton(r) + '</td></tr>';
      }).join('');
      return '<p class="ool-hint">仅比较本浏览器里模式、题目顺序和分值一致的答卷。按得分排名，同分并列。</p>' +
        '<label class="ool-filter">选择试卷<select data-filter="group">' + [...groups.entries()].map(([key, list]) => {
          const first = list[0], s = summary(first);
          return option(key, title(first) + ' · ' + modeLabel(first) + ' · ' + first.items.length + ' 题 / ' + number(s.maximum) + ' 分 · 最近 ' + date(first.submitted), key === groupKey);
        }).join('') + '</select></label>' +
        (rows ? '<div class="ool-tablewrap"><table class="ool-table"><thead><tr><th>名次</th><th>交卷时间</th><th>得分</th><th>用时</th><th>答卷</th></tr></thead><tbody>' + rows + '</tbody></table></div>' : empty('本卷尚无已完成评分的成绩。')) +
        (pending.length ? '<h3>待自评</h3>' + pending.map(r => '<div class="ool-row"><div>' + escape(date(r.submitted)) + '<p>' + scoreText(r) + '</p></div>' + rowButton(r) + '</div>').join('') : '');
    }

    function details() {
      const displayed = detail.items.map((item, index) => ({ item, index })).filter(({ item }) => {
        if (detailFilter === 'mistakes') return item.answered && item.score !== null && item.score < item.points;
        if (detailFilter === 'pending') return item.score === null;
        return true;
      });
      return '<div class="ool-tools">' + button('back', '‹ 返回' + TABS[tab]) + '</div><h3>' + escape(title(detail)) +
        '</h3><p>' + escape(modeLabel(detail)) + '　·　' + escape(date(detail.submitted)) + '　·　' + scoreText(detail) + '</p>' +
        '<label class="ool-filter">显示<select data-filter="detail">' + option('all', '全部题目', detailFilter === 'all') +
        option('mistakes', '已作答失分题', detailFilter === 'mistakes') + option('pending', '待自评', detailFilter === 'pending') + '</select></label>' +
        (displayed.length ? displayed.map(({ item, index }) => {
          const safeRich = item.rich && typeof cleanEditorHTML === 'function' ? cleanEditorHTML(item.rich) : null;
          const refList = item.media.map((file, j) => button('media', '查看' + (file.kind === 'image' ? '图片' : '音频') + ' · ' + file.name,
            'data-item="' + index + '" data-file="' + j + '"')).join('');
          return '<details class="ool-q" data-source="' + item.sourceIndex + '"><summary>' + (index + 1) + '. ' + escape(sections[item.section]) +
            '　' + itemStatus(item) + '　' + (item.score === null ? '—' : number(item.score)) + ' / ' + number(item.points) + ' 分' + (item.flagged ? '　已标记' : '') +
            '</summary><p class="ool-text">' + escape(item.stem) + '</p>' +
            (item.options ? '<div class="ool-text">' + item.options.map((o, i) => String.fromCharCode(65+i) + '．' + escape(o)).join('<br>') + '</div>' : '') +
            '<h4>我的作答</h4>' + (safeRich ? '<div class="ool-answer ool-rich">' + safeRich + '</div>' : '<pre class="ool-answer">' +
              escape(item.media.length && !item.value ? '见所附文件' : answerText(item, item.value)) + '</pre>') +
            (refList ? '<div class="ool-files">' + refList + '</div>' : '') + '<h4>参考答案</h4><pre class="ool-answer">' +
            escape(answerText(item, item.key)) + '</pre>' + (item.section===1?'<p>'+item.key.map((v,i)=>'第 '+(i+1)+' 空 '+(!item.value[i]?.trim()?'未填':v.some(a=>a.normalize('NFKC').trim()===item.value[i].normalize('NFKC').trim())?'正确':'错误')).join('　')+'</p>':'')+
            (item.verdict?'<h4>评测结果</h4>'+item.verdict.points.map(p=>'<p>'+escape(p.label)+' · '+(p.passed?'通过':'未通过')+' · '+number(p.score)+' / '+number(p.maximum)+'</p>').join(''):'')+
            (item.explanation ? '<h4>解析</h4><p class="ool-text">' + escape(item.explanation) + '</p>' : '') + '</details>';
        }).join('') : empty('没有符合条件的题目。'));
    }

    function render() {
      revoke(); body.scrollTop = 0;
      nav.innerHTML = Object.entries(TABS).map(([key, label]) =>
        button('tab', label, 'data-tab="' + key + '" aria-current="' + (tab === key ? 'page' : 'false') + '"')).join('');
      body.innerHTML = detail ? details() : ({ records: history, submissions, mistakes: showMistakes, stats, ranking })[tab]();
    }

    dialog.addEventListener('change', event => {
      const select = event.target.closest('select[data-filter]');
      if (!select) return;
      if (select.dataset.filter === 'group') groupKey = select.value;
      if (select.dataset.filter === 'section') sectionFilter = select.value;
      if (select.dataset.filter === 'detail') detailFilter = select.value;
      render();
      dialog.querySelector('[data-filter="' + select.dataset.filter + '"]')?.focus();
    });
    dialog.addEventListener('click', async event => {
      const control = event.target.closest('button[data-op]');
      if (!control) return;
      const op = control.dataset.op;
      if (op === 'close') { dialog.close(); return; }
      if (op === 'tab') {
        tab = control.dataset.tab; detail = null;
        if(tab==='submissions') runs=await config.runHistory();
        render();
      }
      if (op === 'back') { detail = null; render(); }
      if (op === 'review') {
        detail = records.find(r => r.id === control.dataset.id); detailFilter = 'all'; render();
        if (control.dataset.index !== undefined) {
          const question = body.querySelector('details[data-source="' + Number(control.dataset.index) + '"]');
          if (question) { question.open = true; question.scrollIntoView({ block: 'center' }); }
        }
      }
      if (op === 'retry') {
        const ids = filteredWrong().map(({ item }) => item.sourceIndex);
        if (ids.length) { dialog.close(); config.startSet(ids, '错题重练','wrong'); }
      }
      if (op === 'media') {
        const file = detail.items[Number(control.dataset.item)].media[Number(control.dataset.file)];
        control.disabled = true;
        try {
          const blob = await read('media', s => s.get(file.key));
          if (!control.isConnected) return;
          if (!blob) { control.textContent = '此附件未保存在本机记录中'; return; }
          const url = URL.createObjectURL(blob); urls.add(url);
          const media = document.createElement(file.kind === 'image' ? 'img' : 'audio');
          if (file.kind === 'image') media.alt = file.name;
          else media.controls = true;
          media.src = url; control.replaceWith(media);
        } catch {
          control.disabled = false; control.textContent = '重试读取附件';
        }
      }
    });

    try {
      await writes;
      records = (await read('papers', s => s.getAll())).sort((a, b) => b.submitted - a.submitted || b.started - a.started);
      if(tab==='submissions') runs=await config.runHistory();
      if (!dialog.open) return;
      wrong = mistakes(records).filter(({ item }) => config.bank[item.sourceIndex]);
      for (const r of records) {
        const key = paperKey(r);
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(r);
      }
      render();
    } catch {
      body.textContent = '无法读取本机练习记录。请检查浏览器的站点存储权限后重试。';
    }
  }

  window.OOPRecords = { save, open };
})();
