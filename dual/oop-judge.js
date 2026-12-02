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
  window.OOPJudge = {plans};
})();
