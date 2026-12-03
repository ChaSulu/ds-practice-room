(() => {
  'use strict';

  const test = (label, maximum, check, input = '', setup = '') => ({label, maximum, check, input, setup});

  // Give every submission the same clock at a midnight and an afternoon boundary.
  function clockAt(hour, minute, second) {
    return `import datetime as _dt, time as _tm
_epoch = _tm.mktime((2026, 5, 18, ${hour}, ${minute}, ${second}, 0, 0, -1))
_local, _utc, _fmt, _ctime, _asc = _tm.localtime, _tm.gmtime, _tm.strftime, _tm.ctime, _tm.asctime
class TestDateTime(_dt.datetime):
    @classmethod
    def now(cls, tz=None):
        return cls.fromtimestamp(_epoch, tz)
    @classmethod
    def utcnow(cls):
        return cls.fromtimestamp(_epoch, _dt.timezone.utc).replace(tzinfo=None)
class TestDate(_dt.date):
    @classmethod
    def today(cls):
        return cls.fromtimestamp(_epoch)
_dt.datetime, _dt.date = TestDateTime, TestDate
_tm.time = lambda: _epoch
_tm.time_ns = lambda: int(_epoch * 1_000_000_000)
_tm.localtime = lambda t=None: _local(_epoch if t is None else t)
_tm.gmtime = lambda t=None: _utc(_epoch if t is None else t)
_tm.strftime = lambda fmt, t=None: _fmt(fmt, _local(_epoch) if t is None else t)
_tm.ctime = lambda t=None: _ctime(_epoch if t is None else t)
_tm.asctime = lambda t=None: _asc(_local(_epoch) if t is None else t)`;
  }

  const clockCheck = String.raw`import datetime, re, time
def displays(moment):
    hour, minute, second = moment.hour, moment.minute, moment.second
    separated = rf"(?<!\d)0?{hour}\s*(?::|时|点|小时|\s+)\s*0?{minute}(?!\d)"
    clock12 = rf"(?<!\d)0?{hour % 12 or 12}:0?{minute}(?!\d)"
    period = r"上午|\bam\b" if hour < 12 else r"下午|\bpm\b"
    compact = any(moment.strftime(fmt) in _stdout for fmt in ("%Y%m%d%H%M%S", "%Y%m%d%H%M"))
    struct = f"tm_hour={hour}," in _stdout and f"tm_min={minute}," in _stdout
    return re.search(separated,_stdout) or compact or struct or (re.search(period,_stdout,re.I) and re.search(clock12,_stdout))
v = datetime.datetime.now()
epoch = any(len(n.split(".")[0]) in (10,13,16,19) and abs(float(n)/10**(len(n.split(".")[0])-10)-time.time()) < 2
            for n in re.findall(r"\b\d{10,19}(?:\.\d+)?\b", _stdout))
assert displays(v) or displays(v-datetime.timedelta(seconds=1)) or epoch, "输出中没有本测试时钟对应的时间"`;

  const regexWords = words => `import re
assert re.findall(r"[A-Za-z]+", _stdout) == ${JSON.stringify(words)}, "匹配词或出现顺序不正确"`;
  const trackRegex = `import re
_regex_calls = []
def observe(fn):
    def traced(*args, **kwargs):
        _regex_calls.append(True)
        return fn(*args, **kwargs)
    return traced
for _name in ("compile", "match", "search", "findall", "finditer", "sub", "subn", "split", "fullmatch"):
    setattr(re, _name, observe(getattr(re, _name)))`;

  const lines = 'from pathlib import Path\nrows = Path("data.txt").read_text(encoding="utf-8").splitlines()\n';
  const observeRandom = `import sys
_random_calls = []
def observe(frame,event,arg):
    if event == "c_call" and getattr(arg, "__name__", "") in ("random", "getrandbits", "urandom", "time", "time_ns", "now", "monotonic_ns", "perf_counter_ns"):
        _random_calls.append(True)
sys.setprofile(observe)`;
  const scores = 'c1, c2 = Course("数学", 3), Course("程序设计", 1)\na, b = Student("小明"), Student("小红")\n';
  const demo = `import sys
_enrollments = []
_sorts = []
def observe(frame, event, arg):
    if event == "call" and frame.f_code.co_filename == "作答.py":
        if frame.f_code.co_name == "enroll" and frame.f_code.co_argcount >= 3:
            names = frame.f_code.co_varnames
            _enrollments.append((id(frame.f_locals[names[0]]), id(frame.f_locals[names[1]])))
        if frame.f_code.co_name == "__lt__":
            _sorts.append(True)
    if event == "c_call" and getattr(arg, "__name__", "") in ("sort", "sorted"):
        _sorts.append(True)
sys.setprofile(observe)`;

  const plans = [
    [
      test('当前系统时钟', 3, clockCheck),
      test('凌晨 00:07', 2, clockCheck, '', clockAt(0,7,2)),
      test('下午 16:48', 2, clockCheck, '', clockAt(16,48,36))
    ],
    [
      test('六种目标词', 2, regexWords(['but','bit','hit','bat','hut','hat']), 'but bit hit bat hut hat'),
      test('单词边界和干扰词', 2, regexWords(['bit','hat']), 'rabbits bath bit! (hat), habitat hatter'),
      test('重复匹配与原顺序', 2, regexWords(['hut','bat','hut']), 'hut, bat; hut'),
      test('使用正则且无匹配时不输出目标词', 1,
        'assert _regex_calls, "此题要求使用正则表达式"\n' + regexWords([]), 'hbt ball habits', trackRegex)
    ],
    [
      test('构造字典并读取已有键', 2, 'd = dictclass({"desk": 12, "书": 8})\nassert d.get_dict("书") == 8 and d.get_dict("desk") == 12'),
      test('缺失键返回 not found', 1, 'assert dictclass({}).get_dict("missing") == "not found"'),
      test('正确返回零值和空值', 2, 'd = dictclass({1: 0, 2: None})\nassert d.get_dict(1) == 0 and d.get_dict(2) is None'),
      test('删除指定键并保留其余键', 2, 'd = dictclass({3: "a", 4: "b"})\nd.del_dict(3)\nassert d.get_dict(3) == "not found" and d.get_dict(4) == "b"')
    ],
    [
      test('创建指定文件', 1, 'from pathlib import Path\nassert Path("data.txt").is_file(), "缺少 data.txt"'),
      test('文件恰有 100 行', 2, lines+'assert len(rows) == 100, f"实际 {len(rows)} 行"'),
      test('每行恰有一个整数', 2, lines+'import re\nassert rows and all(re.fullmatch(r"[+-]?[0-9]+", r.strip()) for r in rows)'),
      test('数值范围为 1～100', 1, lines+'assert rows and all(1 <= int(r) <= 100 for r in rows)'),
      test('随机输出具有变化', 1, lines+`values = list(map(int,rows))
assert len(set(values)) > 1, "文件中的整数全部相同"
assert _random_calls or len({b-a for a,b in zip(values,values[1:])}) > 1, "输出为固定等差数列"`, '', observeRandom)
    ],
    [
      test('课程属性与显示格式', 2, 'c = Course("数学", 3)\nassert c.name == "数学" and c.credit == 3 and str(c) == "课程[数学] 学分: 3"'),
      test('选课、保存成绩并更新重复选课', 2, scores+'assert a.name == "小明" and isinstance(a.records, dict)\na.enroll(c1, 60); a.enroll(c1, 84)\nassert a.records == {c1:84} and not b.records'),
      test('成绩上下限与异常', 2, scores+`a.enroll(c1, 0); a.enroll(c2, 100)
for invalid in (-0.1, 100.1):
    try: a.enroll(c1, invalid)
    except ValueError: pass
    else: raise AssertionError("越界必须抛出 ValueError")`),
      test('空成绩和学分加权', 2, scores+'assert a.gpa() == 0\na.enroll(c1, 82); a.enroll(c2, 99)\nassert abs(a.gpa() - 86.25) < 1e-8'),
      test('按平均分升序排列', 1, scores+'a.enroll(c1, 92); b.enroll(c2, 78)\nassert sorted([a,b]) == [b,a]'),
      test('学生输出保留两位小数', 1, scores+'a.enroll(c1, 80); a.enroll(c2, 100)\nassert str(a) == "学生[小明] 加权平均分: 85.00"'),
      test('自编示例含重复选课并排序输出', 2, `assert len({student for student,course in _enrollments}) >= 2, "示例需要创建多名学生并选课"
assert len(_enrollments) > len(set(_enrollments)), "示例需要更新同一门课的成绩"
assert _sorts and _stdout.strip(), "示例需要排序并打印结果"`, '', demo)
    ]
  ];
  const inputName = 'zhao.han';
  const inputNumbers = '3\n5';
  const numericTokens = String.raw`import re
def _numbers(text):
    return list(map(float, re.findall(r"[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?", text)))
`;

  function checkMax(label, points, pairs) {
    return test(label, points, numericTokens + `import inspect, contextlib, io
_functions = [f for f in list(globals().values()) if inspect.isfunction(f) and f.__module__ == "__main__"]
def _matches(f, a, b):
    output = io.StringIO()
    try:
        with contextlib.redirect_stdout(output):
            value = f(a,b)
    except (TypeError, ValueError):
        return False
    if value is None:
        values = _numbers(output.getvalue())
        return bool(values) and values[-1] == max(a,b)
    return value == max(a,b)
assert any(all(_matches(f,a,b) for a,b in ${JSON.stringify(pairs)}) for f in _functions), "自定义函数应给出较大的数"
`, inputNumbers);
  }

  function upperFile(label, points, value) {
    return test(label, points, `from pathlib import Path
content = Path("text.txt").read_text()
assert content.removesuffix("\\n") == ${JSON.stringify(value.toUpperCase())}, "请核对 text.txt 的内容"`, value);
  }

  // Replace the example name in the student's own program without requiring a function interface.
  const changeName = String.raw`import ast, io, contextlib, re
def _try_name(value):
    tree = ast.parse(_student_source)
    for node in ast.walk(tree):
        targets = node.targets if isinstance(node, ast.Assign) else [node.target] if isinstance(node, ast.AnnAssign) else []
        if any(isinstance(t,ast.Name) and t.id == "name" for t in targets):
            node.value = ast.copy_location(ast.Constant(value), node.value)
            break
    output = io.StringIO()
    namespace = {"__name__":"__main__", "input":lambda *args:value}
    with contextlib.redirect_stdout(output):
        exec(compile(tree, "姓名测试", "exec"), namespace)
    return output.getvalue()
`;

  function scoresByLine(label, points, rows, expected) {
    const setup = `from pathlib import Path\nPath("data.txt").write_text(${JSON.stringify(rows)},encoding="utf-8")`;
    return test(label, points, numericTokens + `import math
values = iter(_numbers(_stdout))
for wanted in ${JSON.stringify(expected)}:
    assert any(math.isclose(got,wanted,abs_tol=0.051) for got in values), "请逐行输出总和与平均值"
`, '', setup);
  }

  const dialogue = [
    '小王：我们下次开会时间定在2024-11-04 14:30:00，没问题吧？',
    '小李：没问题，另外，项目截止日期是2025-01-10 17:00:00，请大家记住。',
    '小张：好的，那在2024-12-31 23:59:59之前，我们必须完成所有工作。',
    '小赵：明白了，另外还有一个培训安排在2024-11-15 09:00:00。'
  ].join('\n');
  const dateSetup = trackRegex + '\n_dialogue = ' + JSON.stringify(dialogue);
  const extractDates = String.raw`_used_regex = bool(_regex_calls)
import re, datetime, inspect, ast, io, contextlib
_stamp = r"\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}"
_expected = {"2024-11-04 14:30:00","2025-01-10 17:00:00","2024-12-31 23:59:59","2024-11-15 09:00:00"}
def _date_values(item):
    if isinstance(item, re.Match):
        item = item.group()
    if isinstance(item, datetime.datetime):
        item = str(item)
    if isinstance(item, str):
        return {item.strip().replace("T"," ")} if re.fullmatch(_stamp,item.strip()) else set()
    if isinstance(item,(list,tuple,set)):
        if len(item)==2 and all(isinstance(x,str) for x in item):
            joined = " ".join(item)
            if re.fullmatch(_stamp,joined): return {joined}
        return set().union(*(_date_values(x) for x in item))
    return set()
def _from_output(text):
    found = set()
    for line in text.splitlines():
        if any(word in line for word in ("下次开会","项目截止","之前，我们","培训安排")): continue
        found.update(s.replace("T"," ") for s in re.findall(_stamp,line))
        try:
            found.update(_date_values(ast.literal_eval(line)))
        except (ValueError,SyntaxError):
            pass
    return found
_found = _from_output(_stdout)
_source_values = list(__import__("sys").modules["__main__"].__dict__.values())
for item in _source_values:
    _found.update(_date_values(item))
if not _found:
    for item in _source_values:
        if not (inspect.isfunction(item) and item.__module__ == "__main__"): continue
        try:
            captured = io.StringIO()
            _regex_calls.clear()
            with contextlib.redirect_stdout(captured):
                value = item(_dialogue)
                if inspect.isgenerator(value): value = list(value)
            _used_regex = _used_regex or bool(_regex_calls)
            _found.update(_date_values(value))
            _found.update(_from_output(captured.getvalue()))
        except (TypeError,ValueError):
            continue
assert _used_regex, "请使用正则表达式提取日期和时间"
`;

  const pointMethods = numericTokens + `import math, inspect, io, contextlib
def _methods_ok(cases, checker, allow_output=False):
    for key in dir(Point):
        if key.startswith("__"): continue
        for (x,y),(u,v) in cases:
            a,b = Point(x,y),Point(u,v)
            method = getattr(a,key)
            if not callable(method): break
            try:
                try:
                    inspect.signature(method).bind(b)
                    args = (b,)
                except TypeError:
                    args = (a,b)
                output = io.StringIO()
                with contextlib.redirect_stdout(output):
                    value = method(*args)
                if value is None and allow_output:
                    value = _numbers(output.getvalue())[-1]
                if not checker(value,x,y,u,v): break
            except Exception:
                break
        else:
            return True
    return False
_cases = [((-3,2),(1,5)), ((2,7),(2,7)), ((1.5,-2.5),(-2.5,1.5))]
`;
  const extraPlans = {
    'py-person': [
      test('构造函数分别保存私有姓名和年龄', 3, `for n,a in [("小林",19),("小夏",32)]:
    obj = Person(n,a)
    attrs = [getattr(obj,k) for k in dir(obj) if k.startswith("_") and not k.startswith("__")]
    assert n in attrs and a in attrs, "请用对象的私有属性保存姓名和年龄"`, '小林\n19'),
      test('display 显示每个实例自己的姓名和年龄', 4, numericTokens + `import io, contextlib
people = [(Person("小林",19),"小林",19),(Person("小夏",32),"小夏",32)]
for person,name,age in people:
    output = io.StringIO()
    with contextlib.redirect_stdout(output):
        person.display()
    assert name in output.getvalue() and age in _numbers(output.getvalue()), "显示内容应含此人的姓名和年龄"`, '小林\n19')
    ],
    'py-upper-file': [
      upperFile('混合大小写',3,'PyThon'), upperFile('保留空格和单词顺序',2,'a Blue sky'), upperFile('全小写输入',2,'coding')
    ],
    'py-name': [
      test('姓和名各自首字母大写',2,changeName + String.raw`for s,g in [("zhao","lin"),("wang","han")]:
    result = _try_name(s+"."+g)
    assert re.search(r"(?<![a-zA-Z])"+s.capitalize()+r"(?![a-zA-Z])",result) and re.search(r"(?<![a-zA-Z])"+g.capitalize()+r"(?![a-zA-Z])",result), "请输出姓和名，分别大写首字母"`,inputName),
      test('忽略大小写判断开头和结尾',3,changeName + String.raw`for text, expected in [("zhao.lin",["true","false"]),("wang.han",["false","true"])]:
    assert re.findall(r"(?i:true|false)",_try_name(text).lower()) == expected, "请依次输出两次判断的布尔值"`,inputName),
      test('分别显示拆出的姓和名',2,changeName + String.raw`result = _try_name("lin.qiang").lower()
assert re.search(r"(?<![a-z])lin(?![a-z.])",result) and re.search(r"(?<![a-z.])qiang(?![a-z])",result), "姓和名应分别显示"`,inputName)
    ],
    'py-max': [
      checkMax('不同大小与参数顺序',3,[[9,2],[2,9]]), checkMax('两个负数',2,[[-11,-3],[-4,-12]]), checkMax('两数相等',2,[[0,0],[3.5,3.5]])
    ],
    'py-odd': [
      test('正数的奇偶性',3,'assert is_odd(7) is True and is_odd(8) is False','7'),
      test('负数的奇偶性',2,'assert is_odd(-5) is True and is_odd(-6) is False','-5'),
      test('零是偶数',2,'assert is_odd(0) is False','0')
    ],
    'py-line-scores': [
      scoresByLine('题面样例的总和与平均值',2,'Chinese:86,Math:90,English:92,Physical:78,Program:90\n',[436,87.2]),
      scoresByLine('多行分别统计',3,'Math:12,English:38\nMath:91,English:75\n',[50,25,166,83]),
      scoresByLine('每行的科目数可不同',2,'Math:42,English:67,Physical:50\nMath:19,English:75\n',[159,53,94,47])
    ],
    'py-dates': [
      test('使用正则并提取前两个日期时间',3,extractDates + 'assert {"2024-11-04 14:30:00","2025-01-10 17:00:00"} <= _found, "前两条对话应各有一个完整日期时间"',dialogue,dateSetup),
      test('四个完整日期时间均提取正确',4,extractDates + 'assert _found == _expected, "请核对四条对话的日期时间"',dialogue,dateSetup)
    ],
    'py-point': [
      test('对象具有 x、y 属性并能打印坐标',2,numericTokens + `for x,y in [(-2.5,7),(5,1)]:
    p = Point(x,y)
    assert p.x==x and p.y==y and _numbers(str(p))==[x,y], "打印对象时应显示它的 x、y 坐标"`),
      test('两点距离，包括重合点',3,pointMethods + `def distance(value,x,y,u,v):
    return math.isclose(value,math.hypot(x-u,y-v),rel_tol=1e-8,abs_tol=0.051)
assert _methods_ok(_cases,distance,allow_output=True), "请核对两点之间的直线距离"`),
      test('中点坐标',2,pointMethods + `def middle(value,x,y,u,v):
    if hasattr(value,"x") and hasattr(value,"y"): coords = [value.x,value.y]
    elif isinstance(value,str): coords = _numbers(value)
    elif isinstance(value,dict): coords = [value["x"],value["y"]]
    else: coords = list(value)
    return len(coords)==2 and math.isclose(coords[0],(x+u)/2) and math.isclose(coords[1],(y+v)/2)
assert _methods_ok(_cases,middle), "请返回两坐标的中点"`)
    ]
  };
  window.OOPJudge = {plans, extraPlans};
})();
