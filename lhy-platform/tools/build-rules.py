"""Build the private, offline SQLite index. No network access on the game server."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import sqlite3
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[1]
TABLE = ROOT.parent / 'LHY-Europe.5.0.2/images/table'
DATA = ROOT / 'data'
SITE = 'https://www.rulespal.com/last-hundred-yards'
API = 'https://www.rulespal.com/api/games/last-hundred-yards/'
PINS = {
    'rules': '0e6e98bb09d4d22b2e599496964b0d98c42bdcf6d01228b01793fe43d4702652',
    'faq': '25d914025749a6e5e33fd5a4d61f3fe9fcef347725e6854cadf2c80b11679c3b',
}
FILES = {'rules': 'rulespal-response.json', 'faq': 'rulespal-faq.json'}
AIDS = {'aid1':'玩家提示卡_01.png', 'aid2':'玩家提示卡_02.png', 'track':'LHY Game Trax 2024-01-01.png'}
TITLES = {'4.3.1.1':'非车辆单位失去隐匿', '4.3.1.2':'车辆及乘员失去隐匿', '4.3.1.3':'突击后的隐匿',
          '10.4.6.4':'运输车离场与返回', '10.3.1.2':'撤离途中与敌接邻', '10.4.5.4':'迂回与机械化冲击中的故障或摧毁',
          '11.4.7':'炮击格内单位的影响', '12.6.1':'英勇单位的素质和移动力', '14.3.3.5':'撤退途中与敌接邻'}
EXTRA = {
    'Table of Contents': ('intro', '前言', 3), 'Using the Rules': ('use', '规则使用说明与优先级', 3),
    'Game Abbreviations': ('abbr', '游戏缩写', 2), 'Introduction': ('about','游戏背景',3),
    'Sample Counter Values': ('counter','算子示例',3), 'General': ('general','概述',3),
    'Maps and Sectors': ('maps','任务地图和分区地图',3),
    'Vehicular Maneuver Matrix': ('matrix','车辆移动表',41),
    'Unit Capability Table': ('capability','单位行动一览',42),
}
GROUPS = ['术语与单位','部队构成','地形','游戏流程','激活','反应','移动行动','开火行动','恢复行动','火力结算',
          '突击结算','国籍特性与空降','夜战与随机事件','雷区和铁丝网','任务设置','胜利与可选规则']
TIERS = {'official':'官方裁决','rulebook':'规则书释义','consensus':'社区共识','interpretation':'未确认解读'}

# Keywords aid retrieval only. No machine translations of FAQ answers are treated as rulings.
TERMS = {
    'conceal':'隐匿', 'hidden':'隐藏', 'recover':'恢复', 'rally':'重整', 'regroup':'重组',
    'disrupt':'混乱', 'medic':'军医', 'leader':'军官 排长', 'sniper':'狙击手', 'fate':'命运',
    'initiative':'主动权', 'platoon':'作战排', 'coordinat':'联合激活 协同', 'react':'反应',
    'maneuver':'移动', 'assault':'突击', 'envelop':'夹击', 'enfilade':'侧击', 'feint':'佯攻',
    'shock':'故障', 'retreat':'撤退', 'withdraw':'撤离', 'stack':'堆叠', 'cohesion':'素质',
    'armor':'装甲', 'afv':'装甲战斗车辆', 'vehicle':'车辆', 'mortar':'迫击炮', 'wire':'铁丝网',
    'minefield':'雷区', 'split fire':'分散开火', 'fire':'开火 射击 火力', 'small arms':'轻武器',
    'anti-tank':'反坦克', 'anti tank':'反坦克', 'hindrance':'干扰', 'los':'视线', 'orchard':'果园',
    'blind hex':'盲区', 'terrain':'地形', 'range':'射程', 'bridge':'桥梁', 'building':'建筑',
    'night':'夜间 夜战', 'twilight':'黎明 黄昏', 'hero':'英勇', 'infantry':'步兵', 'squad':'步兵班',
    'casualt':'伤亡', 'time lapse':'时间流逝','russian':'苏联 苏军','japanese':'日本 日军',
    'airborne':'空降','paratroop':'伞降','glider':'滑翔机','overrun':'机械化冲击','overwatch':'警戒',
    'suppres':'压制','rider':'乘员','passenger':'载员','dummy':'假目标','smoke':'烟雾',
    'illumination':'照明','fortified position':'永备工事','improved position':'野战工事',
    'towed gun':'牵引火炮','machine gun':'机枪','victory':'胜利','objective':'任务目标',
}

# Explanations are searchable and attached to both the rule and its derived chart.
# The first ID in each row is the controlling rule, not a generated probability.
NOTES = [
 ('2.3','chart-stack','中文书把两类搭乘者都列为不计入。按 2.3，车外搭乘者（Riders）计入堆叠。','faq-stacking-limit-per-player'),
 ('4.2.1','', '等高视线穿过第三个果园、棕榈树林或灌木格即阻断。前两格按 4.2.4 累加干扰。',''),
 ('4.1.15','chart-conceal','果园、棕榈树林与灌木即使 TEM 为 0，仍按掩护地形判断隐匿。',''),
 ('11.4.10.4','','中文书误印为 11.4.0.4，按 RulesPal 编号归档。除任务另有规定，掷骰不超过 5 恢复。',''),
 ('11.5','chart-anti','ATV 低于 −1 时只能攻击 AV 低于 5 的车辆。RulesPal 的 11.5a 未列出中文书中的苏联反坦克枪例外。',''),
 ('11.3.3','chart-drms','回击刚执行重组反应射击的单位时，不适用卧倒减值。11.3.3n 对带下划线射程的车辆和牵引炮未列中文书中的 SAV 上限。',''),
 ('11.4.6','chart-terrain','FP 免疫迫击炮火。判定同格其他单位的迫击炮 TEM 时，按 11.4.6c 采用其他地形。',''),
 ('13.2','','侧击时按 AEV 判断击毁和等值故障。对原骰 10 的额外故障条件，RulesPal 第 3 步写明与 AV 比较，相差不超过 2。',''),
 ('14.0','chart-stack','每方可有一名军官，LATW 与 FT 共享一个名额。此处优先于提示卡。','faq-participation-limit-both-sides'),
 ('14.3.2.1','chart-destroy','每类条件只计一次，上限 +8。RulesPal 问答与提示卡的部分分值有差别，且问答与条文的德军示例也有出入。请对照具体示例和设计师答复，试算接受手动合计。','faq-vehicle-destruction-drm-stacking'),
 ('19.2.1','','默认隐藏铁丝网，敌军进入立即揭示。敌方排激活结束时，森林格相邻，或其他地形三格内且有视线，也会揭示。任务可另行规定。',''),
]
def dump(value):
    return json.dumps(value, ensure_ascii=False, separators=(',', ':'))

def digest(data):
    return hashlib.sha256(data).hexdigest()

def fetch(args):
    docs = {}
    for name, filename in FILES.items():
        if args.offline:
            data = (args.offline / filename).read_bytes()
        else:
            data = subprocess.check_output(['curl', '-fsSL', '--max-time', '60', API+name])
        print(name, digest(data))
        docs[name] = data
    if any(digest(docs[n]) != PINS[n] for n in PINS):
        raise SystemExit('RulesPal 内容已变更，保留当前库。请核对新版本、条款与执行表后更新 PINS。')
    return docs

def sections(en):
    matches = list(re.finditer(r'^(?:#{2,3} (.+)|\*\*(\d+(?:\.\d+)+)(.*?)\*\*)',en,re.M))
    for i, match in enumerate(matches):
        line, code, title = match.groups()
        if line:
            if line in EXTRA:
                code, title = EXTRA[line][0], line
            else:
                code, title = line.split(' ',1)
        end = matches[i+1].start() if i+1 < len(matches) else len(en)
        yield code, title.strip(' :'), en[match.start():end].strip()

def read_chinese(codes):
    import pymupdf
    d = pymupdf.open(TABLE / '最后一百码规则.pdf')
    if len(d) != 44:
        raise ValueError('中文 PDF 版次不匹配')
    lines = []
    for n in range(4,37):
        # The text layer starts with the right column on page 4. Preserve layout order inside each column.
        page = d[n-1].get_text('dict',flags=pymupdf.TEXTFLAGS_DICT & ~pymupdf.TEXT_PRESERVE_IMAGES)
        content = [(line['bbox'][0], ''.join(s['text'] for s in line['spans']).strip())
                   for block in page['blocks'] for line in block.get('lines',[])
                   if 38 < line['bbox'][1] < 742]
        lines.extend((n,t) for x,t in sorted(content,key=lambda row:row[0]>=305) if t)
    boundaries = []
    for i, (page, line) in enumerate(lines):
        m = re.match(r'^(\d+(?:\.\d+)+)(?![\d.]|[a-z]?\]|。)',line)
        if not m:
            continue
        code = '11.4.10.4' if m[1]=='11.4.0.4' else m[1]
        if code in codes:
            boundaries.append((i,code))
    if [k for i,k in boundaries] != codes:
        import difflib
        raise ValueError([s for s in difflib.ndiff(codes,[k for _,k in boundaries]) if not s.startswith(' ')])
    out = {}
    for j,(start,code) in enumerate(boundaries):
        end = boundaries[j+1][0] if j+1 < len(boundaries) else len(lines)
        chunk = lines[start:end]
        first = re.sub(r'^[\d.]+\s*','',chunk[0][1])
        title = TITLES.get(code,first.split('：')[0].strip())
        buf = []
        for page,t in chunk:
            if re.match(r'^([a-z]\s*[）)]|(?:[ivx]+|[IVX]+|\d+)\.(?!\d)|示例|注意|例外|限制|设计|步骤|•)', t):
                buf.append('\n')
            if buf and buf[-1].endswith(('。','：','！','？','；')):
                buf.append('\n')
            buf.append(re.sub(r'\s+', '', t))
        body = re.sub(r'\n+', '\n', ''.join(buf)).strip()
        if '：' not in chunk[0][1] and code not in TITLES:
            prefix = re.sub(r'\s+', '', chunk[0][1])
            body = prefix + '\n' + body[len(prefix):].lstrip()
        out[code] = (title, body.strip(), chunk[0][0], chunk[-1][0])
    front = ''.join(d[2].get_text().splitlines()[3:])
    for name,(code,title,n) in EXTRA.items():
        zh = {'intro':front.split('系列规则使用说明')[0],
              'use':front.split('系列规则使用说明')[1].split('单位示例')[0],
              'abbr':d[1].get_text().split('游戏缩写')[0].split('LLC')[-1].strip(),
              'general':front.split('概述')[1].split('任务地图和分区地图')[0],
              'maps':front.split('任务地图和分区地图')[1].split('MV（')[0]}.get(code,'')
        out[code] = (title,zh,n,n)
    d.close()
    return out

SCHEMA = """
PRAGMA foreign_keys = ON;
PRAGMA user_version = 1;
CREATE TABLE metadata(key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE sources(id TEXT PRIMARY KEY, path TEXT NOT NULL, sha256 TEXT NOT NULL);
CREATE TABLE entries(id TEXT PRIMARY KEY, kind TEXT NOT NULL, chapter INTEGER, title TEXT NOT NULL,
    subtitle TEXT NOT NULL, zh TEXT NOT NULL, en TEXT NOT NULL, page INTEGER, lastPage INTEGER,
    tier TEXT, url TEXT, tags TEXT NOT NULL, detail TEXT NOT NULL);
CREATE TABLE links(src TEXT REFERENCES entries(id), dst TEXT REFERENCES entries(id), PRIMARY KEY(src,dst));
CREATE INDEX backlinks ON links(dst);
CREATE INDEX chapters ON entries(chapter,kind);
CREATE TABLE rulings(authority TEXT REFERENCES entries(id), chart TEXT REFERENCES entries(id),
    note TEXT NOT NULL, faq TEXT REFERENCES entries(id), PRIMARY KEY(authority,note));
CREATE TABLE aliases(alias TEXT PRIMARY KEY, id TEXT REFERENCES entries(id));
CREATE VIEW charts AS SELECT substr(id,7) AS name, detail FROM entries WHERE kind='chart';
CREATE VIEW rules AS SELECT * FROM entries WHERE kind='rule';
CREATE VIEW faq AS SELECT * FROM entries WHERE kind='faq';
"""
def build(db, docs):
    db.executescript(SCHEMA)
    for name, data in docs.items():
        db.execute('INSERT INTO sources VALUES(?,?,?)',(name, API+name,digest(data)))
    for name, file in dict(AIDS,pdf='最后一百码规则.pdf').items():
        db.execute('INSERT INTO sources VALUES(?,?,?)',(name, file, digest((TABLE/file).read_bytes())))
    en = docs['rules'].decode()
    faq = json.loads(docs['faq'])
    if '*Series Rules v4.3, Version 04-26-2026.' not in en or faq['code']!='last-hundred-yards':
        raise ValueError('RulesPal 版次或游戏不匹配')
    rules = list(sections(en))
    codes = [key for key,_,_ in rules if key[0].isdigit()]
    if len(codes)!=266 or [k for k in codes if k.endswith('.0')] != [f'{n}.0' for n in range(1,24)]:
        raise ValueError('章节不完整')
    zh = read_chinese(codes)
    links = {}
    def add(key,kind,title,subtitle='',cn='',english='',page=None,last=None,tier=None,url=None,tags='',detail=None,refs=()):
        chapter = int(key.split('.')[0]) if key[0].isdigit() else None
        db.execute('INSERT INTO entries VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',
                   (key,kind,chapter,title,subtitle,cn,english,page,last,tier,url,tags,dump(detail or {})))
        links[key] = set(refs) - {key}

    def references(text):
        return {key for key in re.findall(r'(?<![\d.])\d+(?:\.\d+)+(?!\d|\.\d)',text) if key in codes}
    for key,title,text in rules:
        name,body,page,last = zh[key]
        refs = references(text)
        if key[0].isdigit() and not key.endswith('.0'):
            refs.add(key.rsplit('.',1)[0] if key.count('.')>1 else key.split('.')[0]+'.0')
        tags = '11.4.0.4' if key=='11.4.10.4' else ''
        add(key,'rule',name,title,body,text,page,last,url=SITE+'/rulebook',tags=tags,refs=refs)
    for k in range(1,24):
        db.execute('INSERT INTO aliases VALUES(?,?)',(str(k),str(k)+'.0'))
    db.execute("INSERT INTO aliases VALUES('11.4.0.4','11.4.10.4')")
    # Index lettered clauses without treating references inside prose as headings.
    for key,_,text in rules:
        if key in codes:
            for letter in sorted(set(re.findall(r'^([a-z])\)',text,re.M))):
                db.execute('INSERT INTO aliases VALUES(?,?)',(key+letter,key))
    for key,_,text in rules:
        if key in ('5.0','6.0'):
            for roman in re.findall(r'^\*\*([IV]+)\. ',text,re.M):
                db.execute('INSERT INTO aliases VALUES(?,?)',(key[0]+'.'+roman,key))
    db.execute("INSERT INTO aliases VALUES('6.II.4','6.0')")
    for e in faq['entries']:
        tier = e['tier']
        refs = references(' '.join([e['question'], e['answer'], e.get('rationale','')] +
                          [s.get('section','') for s in e['sources']]))
        terms = (e['question']+' '+e['answer']).lower()
        tags = ' '.join(zh[k][0] for k in sorted(refs))
        tags += ' ' + ' '.join(v for k,v in TERMS.items() if re.search(r'\b'+k, terms))
        if e['url'] != SITE+'/faq/'+e['id'] or not re.fullmatch('[a-z0-9-]+',e['id']):
            raise ValueError('未知问答链接')
        group = GROUPS[faq['groups'].index(e['group'])]
        add('faq-'+e['id'],'faq',e['question'],group+' · '+TIERS[tier],english=e['answer'],tier=tier,
            url=e['url'],tags=tags,detail=e,refs=refs)
    charts = json.loads(subprocess.check_output(['node','--input-type=module','-e',
        "import {charts} from './tools/charts.ts'; console.log(JSON.stringify(charts))"],cwd=ROOT))
    for key,c in charts.items():
        if any(len(row)!=len(c['columns']) for row in c['rows']):
            raise ValueError(key)
        refs = {ref if ref in codes else '5.0' if ref=='5.VI' else None for ref in c['ref'].split()}
        if None in refs:
            raise ValueError(c['ref'])
        if key=='terrain':
            refs.update(row[-1] for row in c['rows'])
        add('chart-'+key,'chart',c['title'],c['ref'],cn=c['note'],tags=dump([c['columns'],c['rows']]),
            detail=c,refs=refs)
    for authority,chart,note,faq_id in NOTES:
        db.execute('INSERT INTO rulings VALUES(?,?,?,?)',(authority,chart or None,note,faq_id or None))
        for key in filter(None,(authority,chart)):
            db.execute("UPDATE entries SET tags=tags||' '||? WHERE id=?",(note,key))
            if faq_id:
                links[key].add(faq_id)
    for key,refs in links.items():
        db.executemany('INSERT INTO links VALUES(?,?)',[(key,r) for r in sorted(refs)])
    meta = dict(site=SITE, edition='v4.3', versionDate='2026-04-26',faqDate=faq['updated'],
                chapters=23, numbered=len(codes),rules=len(rules),faq=len(faq['entries']),charts=len(charts))
    db.executemany('INSERT INTO metadata VALUES(?,?)',[(k,dump(v)) for k,v in meta.items()])
    db.commit()
    if db.execute('PRAGMA integrity_check').fetchone()[0]!='ok':
        raise ValueError('SQLite 完整性检查失败')
    print(meta)

if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--offline',type=Path,help='use two previously downloaded RulesPal files')
    parser.add_argument('--verify',action='store_true',help='compare upstream hashes only')
    args = parser.parse_args()
    docs = fetch(args)
    if not args.verify:
        DATA.mkdir(exist_ok=True)
        with tempfile.TemporaryDirectory(dir=DATA) as td:
            path = Path(td) / 'rules.sqlite'
            db = sqlite3.connect(path)
            try:
                build(db,docs)
            finally:
                db.close()
            path.replace(DATA / path.name)
