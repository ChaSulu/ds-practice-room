(() => {
  'use strict';
  const scriptURL = document.currentScript.src;
  const modules = new Map();
  let active, automatic, queue=Promise.resolve();
  const idleWaiters=new Set();
  const sessions = new Map();

  const samples = [
    {
      starts: '编程实现：输出当前的系统时间',
      description: '检查输出是否包含当前本地小时和分钟，例如 14:05。',
      check: `import datetime, re
now = datetime.datetime.now()
moments = (now, now - datetime.timedelta(minutes=1))
assert any(re.search(r"(?<!\d)0?" + str(t.hour) + r"[:时]" + f"{t.minute:02d}" + r"(?!\d)", _stdout) for t in moments), "输出中未找到当前的小时和分钟"`
    },
    {
      starts: '利用正则表达式识别',
      description: '输入含六个目标词和两个干扰词，检查输出中的单词与顺序。',
      input: 'bat bit but hat hit hut bath habit',
      check: `import re
assert re.findall(r"[A-Za-z]+", _stdout) == "bat bit but hat hit hut".split(), "期望依次输出 bat、bit、but、hat、hit、hut"`
    },
    {
      starts: '编程实现：自定义一个字典类',
      description: '构造含零值的字典，检查查询、删除与缺失键的返回值。',
      check: `d = dictclass({"a": 0, "b": 2})
assert d.get_dict("a") == 0, "已有键 a 的值应为 0"
d.del_dict("a")
assert d.get_dict("a") == "not found", "删除 a 后应返回 not found"
assert d.get_dict("b") == 2, "删除 a 后应保留 b 的值"`
    },
    {
      starts: '创建文件 data.txt',
      description: '读取本次运行生成的 data.txt，检查 100 行及每行的整数范围。',
      check: `from pathlib import Path
lines = Path("data.txt").read_text(encoding="utf-8").splitlines()
assert len(lines) == 100, f"期望 100 行，实际 {len(lines)} 行"
for i, line in enumerate(lines, 1):
    try: value = int(line.strip())
    except ValueError: raise AssertionError(f"第 {i} 行不是整数")
    assert 1 <= value <= 100, f"第 {i} 行超出 1 到 100 的范围"`
    },
    {
      starts: '设计学生选课与成绩单程序',
      description: '检查空成绩、重复选课、加权平均分、学生排序、输出格式与越界成绩。',
      check: `maths, coding = Course("数学", 3), Course("程序设计", 1)
assert str(maths) == "课程[数学] 学分: 3", "请检查课程字符串格式"
a, b = Student("小明"), Student("小红")
assert a.gpa() == 0, "无课程时平均分应为 0"
a.enroll(maths, 70); a.enroll(maths, 80); a.enroll(coding, 100)
b.enroll(maths, 90); b.enroll(coding, 86)
assert abs(a.gpa() - 85) < 1e-7 and abs(b.gpa() - 89) < 1e-7, "请检查更新成绩及学分加权"
assert sorted([b, a]) == [a, b], "学生应按平均分升序排列"
assert str(a) == "学生[小明] 加权平均分: 85.00", "请检查学生字符串格式"
for invalid in (-1, 101):
    try: a.enroll(maths, invalid)
    except ValueError: pass
    else: raise AssertionError("越界成绩应抛出 ValueError")`
    }
  ];

  const extraSamples = [
    ['py-person', '编程实现：定义一个类 Person', '用两个不同的姓名和年龄检查实例属性和显示方法。'],
    ['py-upper-file', '从键盘输入一个字符串', '输入英文字符串后，检查 text.txt 保存的内容。', 'PyThon'],
    ['py-name', '将全部小写的姓名拼音赋给 name', '替换姓名，检查大小写、前后缀判断与拆分结果。', 'zhao.han'],
    ['py-max', '自定义函数，求两个数', '调用你定义的函数，检查参数顺序、负数和相等值。', '3\n5'],
    ['py-odd', '编写一个 Python 函数 is_odd', '检查正数、零和负数的奇偶性。', '7'],
    ['py-line-scores', '文件 data.txt 中有多行数据', '提供已有的 data.txt，逐行核对总和与平均值。'],
    ['py-dates', '编程实现：利用正则表达式提取给定字符串', '检查正则提取的完整日期时间。'],
    ['py-point', '定义类表示二维坐标系', '检查坐标显示、两点距离与中点坐标。']
  ].map(([key, starts, description, input]) => ({key, starts, description, input}));

  function findSample(q) {
    return extraSamples.find(s => s.key === q.judgeKey)
      || samples.find(s => q.prompt.startsWith(s.starts))
      || extraSamples.find(s => q.prompt.startsWith(s.starts));
  }

  function loadScript(file, global) {
    if (!modules.has(file)) {
      const loading = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = new URL(file,scriptURL).href;
        script.onload = () => resolve(window[global]);
        script.onerror = () => {
          script.remove();
          modules.delete(file);
          reject(new Error('无法读取本机评测文件 '+file));
        };
        document.head.append(script);
      });
      modules.set(file,loading);
    }
    return modules.get(file);
  }

  // This function is serialized into a worker created by the opaque-origin frame.
  function pythonWorker() {
    self.onmessage = async ({data}) => {
      try {
        async function unpack(name) {
          const bytes = Uint8Array.from(atob(data.assets[name]), c => c.charCodeAt(0));
          const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
          return new Response(stream).arrayBuffer();
        }
        const [loader, asm, wasm, stdlib, lock] = await Promise.all(
          ['pyodide.js','pyodide.asm.js','pyodide.asm.wasm','python_stdlib.zip','pyodide-lock.json'].map(unpack));
        const base = 'https://python.invalid/';
        const bytes = new Map([
          [base + 'pyodide.asm.wasm', [wasm, 'application/wasm']],
          [base + 'python_stdlib.zip', [stdlib, 'application/zip']],
          [base + 'pyodide-lock.json', [lock, 'application/json']]
        ]);
        self.fetch = async resource => {
          const file = bytes.get(resource instanceof Request ? resource.url : String(resource));
          if (!file) throw Error('本次运行仅提供随预览附带的 Python 标准库。');
          return new Response(file[0], {headers: {'Content-Type': file[1]}});
        };
        const bootstrap = URL.createObjectURL(new Blob([loader, '\n', asm], {type:'text/javascript'}));
        try { importScripts(bootstrap); } finally { URL.revokeObjectURL(bootstrap); }
        const py = await self.loadPyodide({indexURL:base, jsglobals:Object.create(null)});
        self.postMessage({type:'running'});
        py.globals.set('student_source',data.source);
        py.globals.set('test_input',data.input);
        py.globals.set('test_source',data.check);
        py.globals.set('test_setup',data.setup);
        const result = py.runPython(`
import contextlib, io, json, os, sys, traceback, types

class OutputLimit(io.StringIO):
    def write(self, text):
        if self.tell() + len(text) > 64000:
            raise RuntimeError("输出超过 64000 个字符，请检查循环或减少打印量。")
        return super().write(text)

def execute(source, supplied_input, test, setup):
    old_main, old_stdin = sys.modules["__main__"], sys.stdin
    module = types.ModuleType("__main__")
    module.__file__ = "作答.py"
    sys.modules["__main__"] = module
    sys.stdin = io.StringIO(supplied_input)
    out, err = OutputLimit(), OutputLimit()
    result = {"error": "", "sample": "", "file": ""}
    fixtures = {}
    try:
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            if setup:
                exec(compile(setup, "测试准备", "exec"), fixtures)
            try:
                exec(compile(source, "作答.py", "exec"), module.__dict__)
            except SystemExit as exc:
                if exc.code not in (None, 0): raise
            finally:
                sys.setprofile(None)
            if test:
                for stream in list(module.__dict__.values()):
                    if isinstance(stream, io.IOBase) and not stream.closed and stream.writable():
                        stream.flush()
                scope = dict(fixtures)
                scope.update(module.__dict__, _stdout=out.getvalue(), _student_source=source)
                try:
                    exec(compile(test, "样例检查", "exec"), scope)
                    result["sample"] = "通过"
                except BaseException as exc:
                    result["sample"] = "未通过"
                    result["error"] = type(exc).__name__ + ": " + str(exc)
    except BaseException as exc:
        trace = exc.__traceback__
        result["error"] = "".join(traceback.format_exception(type(exc), exc, trace.tb_next if trace else None))
    finally:
        sys.stdin, sys.modules["__main__"] = old_stdin, old_main
    if os.path.isfile("data.txt"):
        with open("data.txt", "r", encoding="utf-8", errors="replace") as f:
            result["file"] = "".join(f.readline(120) for _ in range(6)).rstrip()
    result["out"], result["err"] = out.getvalue(), err.getvalue()
    return json.dumps(result, ensure_ascii=False)

execute(student_source, test_input, test_source, test_setup)
`);
        self.postMessage({type:'done',result:JSON.parse(result)});
      } catch (error) {
        self.postMessage({type:'error',message:String(error.message || error)});
      }
    };
  }

  // Only messages on this private port are relayed. The iframe and its worker
  // have an opaque origin; the CSP allows the local runtime blobs, not network.
  function frameBridge() {
    addEventListener('message', event => {
      if (event.source !== parent || !event.ports[0]) return;
      const port = event.ports[0];
      const url = URL.createObjectURL(new Blob([event.data.worker],{type:'text/javascript'}));
      const worker = new Worker(url);
      worker.onmessage = ({data}) => port.postMessage(data);
      worker.onerror = e => port.postMessage({type:'error',message:e.message || 'Python 运行器启动失败。'});
      port.onmessage = ({data}) => {
        if (data.type === 'stop') { worker.terminate(); URL.revokeObjectURL(url); }
      };
      worker.postMessage(event.data.task);
    }, {once:true});
  }

  function readHistory(key) {
    return JSON.parse(localStorage.getItem(key) || '[]');
  }

  function historyText(value, limit) {
    return value.length <= limit ? value : value.slice(0,limit) + '\n…（记录已截短）';
  }

  function saveHistory(job,status,output) {
    const state=job.state;
    const record={time:job.started, type:job.type, status,
      code:historyText(job.source,12000), input:historyText(job.input,4000), output:historyText(output,6000)};
    if(job.verdict)record.verdict=job.verdict;
    let history=state.history;
    if(state.historySaved) {
      try {history=readHistory(state.key);} catch {state.historySaved=false;}
    }
    state.history=[record,...history].slice(0,10);
    try {localStorage.setItem(state.key,JSON.stringify(state.history));state.historySaved=true;}
    catch {state.historySaved=false;}
  }

  function drawHistory(view,state) {
    if(view.lastHistory===state.history)return;
    view.lastHistory=state.history;
    const section=view.querySelector('.oop-history'), list=section.querySelector('.oop-history-list');
    section.hidden=!state.history.length;
    section.querySelector('summary').textContent='运行记录（'+state.history.length+'）'+(state.historySaved?'':' · 仅本页');
    list.replaceChildren();
    for(const entry of state.history) {
      const row=document.createElement('details'), title=document.createElement('summary');
      const date=new Date(entry.time).toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false});
      title.textContent=date+'　'+entry.type+'　'+entry.status;
      row.append(title);
      for(const [name,value] of [['标准输入',entry.input],['运行输出',entry.output],['本次代码',entry.code]]) {
        const label=document.createElement('strong'), text=document.createElement('pre');
        label.textContent=name; text.textContent=value||'（空）'; row.append(label,text);
      }
      list.append(row);
    }
  }

  function update(state) {
    for (const view of document.querySelectorAll('.oop-run-box')) {
      if (view.runnerState !== state) continue;
      view.querySelector('.oop-run-status').textContent = state.status;
      const output = view.querySelector('.oop-output');
      output.textContent = state.output;
      output.hidden = !state.output;
      view.querySelector('.oop-stop').hidden = !state.busy;
      for (const button of view.querySelectorAll('.oop-run-action')) button.disabled = state.busy;
      drawHistory(view,state);
      drawVerdict(view);
    }
  }

  function cancelJob(job) {
    if (active !== job) return;
    release();
    job.cancelCase?.();
    saveHistory(job,'已停止。',job.state.output);
    Object.assign(job.state,{status:'已停止。',busy:false});
    update(job.state);
  }

  function release() {
    active=null;
    for(const resolve of idleWaiters)resolve();
    idleWaiters.clear();
  }

  function runOne(job,assets,point,onStart) {
    return new Promise((resolve,reject) => {
      const frame=document.createElement('iframe');
      let port, timer;
      function end() {
        clearTimeout(timer);
        if(port) {port.postMessage({type:'stop'});port.close();}
        frame.remove();
        job.cancelCase=null;
      }
      function fail(message) {end();reject(new Error(message));}
      function complete(result) {end();resolve(result);}
      job.cancelCase=()=>fail('已停止。');
      timer=setTimeout(()=>fail('运行库启动超时，可重试。'),30000);
      frame.hidden=true;
      frame.setAttribute('sandbox','allow-scripts');
      const policy="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob:; worker-src blob:; connect-src 'none'; base-uri 'none'; form-action 'none'";
      frame.srcdoc='<meta http-equiv="Content-Security-Policy" content="'+policy+'"><script>('+frameBridge.toString()+')()<\/script>';
      frame.onload=()=>{
        const channel=new MessageChannel();
        port=channel.port1;
        port.onmessage=({data})=>{
          if(data.type==='running') {
            clearTimeout(timer);
            timer=setTimeout(()=>complete({error:'执行超过 8 秒，已终止。'}),8000);
            onStart();
          } else if(data.type==='error') fail(data.message);
          else if(data.type==='done') complete(data.result);
        };
        frame.contentWindow.postMessage({
          worker:'('+pythonWorker.toString()+')();',
          task:{assets,source:job.source,input:point.input||'',check:point.check||'',setup:point.setup||''}
        },'*',[channel.port2]);
      };
      document.body.append(frame);
    });
  }

  function verdictText(verdict) {
    return verdict.points.map(p=>(p.passed?'通过':'未通过')+'　'+p.label+'　'+p.score+' / '+p.maximum+' 分'+
      (p.detail?'\n  '+p.detail:'')).join('\n');
  }

  function editorSource(host,fallback) {
    const editor=host?.querySelector('textarea[data-essay], .editor-rich');
    return (editor?('value' in editor?editor.value:editor.innerText):fallback||'').replaceAll('\u00a0',' ');
  }

  async function assess(job,q,assets,report=()=>{}) {
    const sample=findSample(q);
    if(!sample)throw Error('此题尚未配置测试点。');
    const judge=await loadScript('oop-judge.js','OOPJudge');
    const plan=sample.key?judge.extraPlans[sample.key]:judge.plans[samples.indexOf(sample)], results=[];
    for(const point of plan) {
      if(job!==active && job!==automatic)throw Error('已停止。');
      const status='测试点 '+(results.length+1)+' / '+plan.length+'　'+point.label;
      report(status);
      const result=await runOne(job,assets,point,()=>report(status));
      const passed=result.sample==='通过';
      let detail=passed?'':historyText(result.error||'结果不符合要求',2000);
      if(detail==='AssertionError: ')detail='结果不符合要求';
      results.push({label:point.label,passed,score:passed?point.maximum:0,maximum:point.maximum,detail});
      report(status,verdictText({points:results}));
    }
    return {time:Date.now(),source:job.source,score:results.reduce((sum,p)=>sum+p.score,0),
      maximum:results.reduce((sum,p)=>sum+p.maximum,0),points:results};
  }

  function grade(q,source) {
    async function start() {
      while(active)await new Promise(resolve=>idleWaiters.add(resolve));
      const job={source:source.replaceAll('\u00a0',' '),started:Date.now(),type:'交卷评测',input:'',state:stateFor(q)};
      automatic=job;
      try {
        const assets=await loadScript('oop-python/runtime.js','OOPPythonAssets');
        const verdict=await assess(job,q,assets);
        job.verdict={time:verdict.time,score:verdict.score,maximum:verdict.maximum,points:verdict.points};
        saveHistory(job,'交卷评测　'+verdict.score+' / '+verdict.maximum+' 分',verdictText(verdict));
        update(job.state);
        return verdict;
      } finally {automatic=null;}
    }
    const result=queue.then(start);
    queue=result.catch(()=>{});
    return result;
  }

  async function run(view,mode,sample,config) {
    const state=view.runnerState, host=view.previousElementSibling;
    const source=editorSource(host,config.answers[config.i]);
    if (!source.trim()) {
      state.status='请先在上方编写 Python 代码。';update(state);host.querySelector('.essay')?.focus();return;
    }
    if (active) cancelJob(active);
    const job={state,source,type:mode,input:mode==='试运行'?state.input:mode==='样例自测'?sample.input||'':'',started:Date.now()};
    active=job;
    function report(status,output) {
      state.status=status;
      if (output!==undefined) state.output=output;
      update(state);
    }
    function finish(status,output='') {
      if (active!==job) return;
      release();state.busy=false;saveHistory(job,status,output);report(status,output);
    }
    state.busy=true;report('正在启动本地 Python…','');
    try {
      const assets=await loadScript('oop-python/runtime.js','OOPPythonAssets');
      if (active!==job) return;
      if (mode==='提交评测') {
        const verdict=await assess(job,config.q,assets,report);
        if(active!==job)return;
        const {score,maximum,points}=verdict;
        const saved=config.onVerdict(config.i,verdict);
        if(saved!==false) view.currentVerdict=verdict;
        job.verdict={time:verdict.time,score,maximum,points};
        finish('评测完成　'+score+' / '+maximum+' 分'+(saved===false?'（答卷已更改，此次分数未写入）':''),verdictText(verdict));
        return;
      }
      const checking=mode==='样例自测';
      const point=checking && sample.key
        ? (await loadScript('oop-judge.js','OOPJudge')).extraPlans[sample.key][0]
        : {input:job.input,check:checking?sample.check:''};
      const r=await runOne(job,assets,point,()=>report(checking?'正在检查样例…':'正在运行…'));
      const lines=[r.out,r.err,r.error,r.file&&'data.txt（前 6 行）\n'+r.file].filter(Boolean);
      finish(r.sample?'样例'+r.sample:r.error?(r.error.includes('8 秒')?'执行超时':'运行出错'):'运行完成',
        lines.join('\n').trimEnd()||(checking?'':'程序没有输出。'));
    } catch(error) {finish('运行未完成',error.message);}
  }

  function historyKey(q) {
    const base='oop-python-history-v1:personal:'+q.prompt;
    if(window.oopStorageKey)return window.oopStorageKey(base);
    const participant=window.__classEntry?.participant;
    return participant?'oop-python-history-v1:'+participant+':'+q.prompt:base;
  }

  function history(q) {
    const key=historyKey(q), state=sessions.get(key);
    if(state&&!state.historySaved)return state.history;
    try {return readHistory(key);} catch {return [];}
  }

  function stateFor(q) {
    const key=historyKey(q);
    let state=sessions.get(key);
    if(!state) {
      state={key,input:'',output:'',status:'',busy:false,history:[],historySaved:true};
      try{state.history=readHistory(key);}catch{state.historySaved=false;}
      sessions.set(key,state);
    }
    return state;
  }

  function drawVerdict(view) {
    const record=view.currentVerdict, holder=view.querySelector('.oop-verdict');
    holder.hidden=!record;
    if (!record) return;
    const isCurrent=record.source===editorSource(view.previousElementSibling,view.answer);
    holder.querySelector('summary').textContent=(isCurrent?'本题评测':'代码已修改，请重新评测')+' · '+record.score+' / '+record.maximum+' 分';
    if (holder.lastRecord!==record) {
      holder.lastRecord=record;
      holder.querySelector('pre').textContent=new Date(record.time).toLocaleString('zh-CN')+'\n'+verdictText(record);
    }
  }

  function mount(root,{bank,answers,submitted,verdicts={},onVerdict}) {
    if (!document.getElementById('oop-run-style')) {
      const style=document.createElement('style'); style.id='oop-run-style';
      style.textContent=`.oop-run-box{margin-top:10px;font:14px/1.6 "Microsoft YaHei",sans-serif;color:#405267}.oop-run-controls{display:flex;flex-wrap:wrap;align-items:center;gap:8px}.oop-run-box button{border:1px solid #bacedf;border-radius:5px;background:white;color:#265980;font:inherit;padding:4px 12px;cursor:pointer}.oop-run-box button:hover{background:#eff6fc}.oop-run-box button:disabled{opacity:.55}.oop-run-box .oop-stop{color:#9d4143}.oop-run-box summary{cursor:pointer}.oop-run-box details{margin-top:5px}.oop-run-box p{margin:4px 0 8px}.oop-run-box textarea{width:100%;box-sizing:border-box;min-height:50px;padding:7px;border:1px solid #cbd8e1;border-radius:4px;font:13px/1.5 Consolas,monospace}.oop-run-box pre{margin:8px 0;padding:10px;background:#f4f7fa;border:1px solid #dce5ec;border-radius:5px;max-height:220px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;font:13px/1.6 Consolas,monospace}.oop-run-status{font-size:13px;color:#426171}.oop-run-box [hidden]{display:none!important}`;
      document.head.append(style);
    }
    const hosts=Array.from(root.querySelectorAll('.editor-host[data-edit-question]'));
    if(root.matches?.('.editor-host[data-edit-question]'))hosts.unshift(root);
    for(const host of hosts) {
      const i=Number(host.dataset.editQuestion), q=bank[i];
      if(q?.section!==4)continue;
      const mounted=host.nextElementSibling;
      if(mounted?.classList.contains('oop-run-box')) {
        mounted.currentVerdict=verdicts[i];
        drawVerdict(mounted);
        continue;
      }
      const sample=findSample(q);
      const state=stateFor(q), config={q,i,answers,onVerdict};
      const view=document.createElement('section');
      view.answer=answers[i];view.currentVerdict=verdicts[i];
      view.className='oop-run-box';view.runnerState=state;view.setAttribute('aria-label','本地 Python 试运行');
      view.innerHTML='<div class="oop-run-controls"><button type="button" class="oop-run-action oop-run">运行代码</button>'+
        (sample?'<button type="button" class="oop-run-action oop-check">样例自测</button>':'')+
        (sample && !submitted && onVerdict?'<button type="button" class="oop-run-action oop-judge">提交评测</button>':'')+
        '<button type="button" class="oop-stop" hidden>停止</button><span class="oop-run-status" role="status"></span></div>'+
        '<details><summary>标准输入'+(sample?'与样例说明':'')+'</summary><textarea rows="2" aria-label="Python 标准输入" placeholder="每行一次输入"></textarea>'+
        '<p class="oop-sample"></p></details><pre class="oop-output" hidden></pre>'+
        '<details class="oop-verdict" hidden><summary>本题评测</summary><pre></pre></details>'+
        '<details class="oop-history" hidden><summary>运行记录</summary><div class="oop-history-list"></div></details>';
      const input=view.querySelector('textarea');
      input.value=state.input; input.oninput=()=>{state.input=input.value;};
      if(sample){
        const explanation=view.querySelector('.oop-sample');
        explanation.textContent=sample.description+(sample.input?' 输入样例：'+sample.input:'')+' 样例自测仅供练习。';
        view.querySelector('.oop-check').onclick=()=>run(view,'样例自测',sample,config);
      }
      view.querySelector('.oop-run').onclick=()=>run(view,'试运行',sample,config);
      const submit=view.querySelector('.oop-judge');
      if(submit)submit.onclick=()=>run(view,'提交评测',sample,config);
      view.querySelector('.oop-stop').onclick=()=>{if(active?.state===state)cancelJob(active);};
      host.after(view);update(state);
    }
  }
  addEventListener('storage',event=>{
    for(const state of sessions.values()){
      if(event.key!==state.key)continue;
      try{state.history=readHistory(state.key);state.historySaved=true;update(state);}catch{}
    }
  });
  document.addEventListener('input',e=>{
    const view=e.target.closest('.editor-host')?.nextElementSibling;
    if(view?.classList.contains('oop-run-box'))drawVerdict(view);
  });
  addEventListener('pagehide',()=>{
    if(active)cancelJob(active);
    automatic?.cancelCase?.();
    automatic=null;
  });
  window.OOPRunner={mount,grade,history};
})();
