"""Read approved public index pages, not test papers; output a metadata snapshot."""
import argparse, hashlib, json, re, sys, tempfile
from datetime import datetime
from html.parser import HTMLParser
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit,urljoin,parse_qs,urlencode
from urllib.request import Request,build_opener,HTTPRedirectHandler,ProxyHandler
from zoneinfo import ZoneInfo

ROOT=Path(__file__).resolve().parents[2]
INDEX='https://www.cchs.kh.edu.tw/ischool/publish_page/3/?cid=558'
CAP='https://cap.rcpet.edu.tw/examination.html'
MAX=512_000
TZ=ZoneInfo('Asia/Taipei')
class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *a, **k): return None
class Anchors(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True);self.rows=[];self.cur=None
    def handle_starttag(self,tag,attrs):
        if tag=='a':self.cur=(dict(attrs).get('href',''),[])
    def handle_endtag(self,tag):
        if tag=='a' and self.cur is not None:
            href,parts=self.cur;self.rows.append((href,''.join(parts).strip()));self.cur=None
    def handle_data(self,text):
        if self.cur is not None:self.cur[1].append(text)

def entry(title, category, publisher, link, year=None, basis=None, school=None, term=None, rights='link_only', memo='', subject=None):
    key=hashlib.sha256(f'{category}|{publisher}|{year}|{basis}|{term}|{subject}|{link}'.encode()).hexdigest()[:20]
    return dict(id=key,title=title,category=category,school=school,publisher=publisher,url=link,
                rocYear=year,yearBasis=basis,term=term,rights=rights,memo=memo,subject=subject)

def school_catalog(html):
    p=Anchors();p.feed(html);p.close()
    found={}
    for href,title in p.rows:
        m=re.fullmatch(r'(1[01][0-9])學年度第([一二])學期',title)
        if not m or int(m[1])<108:continue
        u=urlsplit(urljoin(INDEX,href)); q=parse_qs(u.query)
        if u.scheme!='https' or u.netloc!='www.cchs.kh.edu.tw' or u.path not in ('/ischool/publish_page/3','/ischool/publish_page/3/') or set(q)!={'cid'} or len(q['cid'])!=1 or not q['cid'][0].isdigit() or q['cid'][0]=='558':continue
        link='https://www.cchs.kh.edu.tw/ischool/publish_page/3/?'+urlencode({'cid':q['cid'][0]})
        k=(int(m[1]),m[2])
        if k in found and found[k]['url']!=link:raise ValueError('ambiguous school term')
        found[k]=entry(title+'國中段考目錄','school_exam','高雄市立中正高中教務處',link,int(m[1]),'school_year','高雄市立中正高中國中部',m[2],memo='學期目錄，科目、考次及題數尚未逐卷核對。')
    if not found:raise ValueError('index shape changed')
    return sorted(found.values(),key=lambda x:(x['rocYear'],x['term']),reverse=True)

class PaperTable(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True);self.tables=[];self.depth=0;self.cell=None;self.row=None
    def handle_starttag(self,t,a):
        if t=='table':
            self.depth+=1
            if self.depth==1:self.tables.append([])
        if self.depth!=1:return
        if t=='tr':self.row=[]
        if t in {'th','td'} and self.row is not None:self.cell=[[],[]]
        if t=='a' and self.cell is not None:self.cell[1].append(dict(a).get('href',''))
    def handle_endtag(self,t):
        if self.depth==1:
            if t in {'th','td'} and self.cell is not None and self.row is not None:
                self.row.append((''.join(self.cell[0]).strip(),self.cell[1]));self.cell=None
            if t=='tr' and self.row is not None:self.tables[-1].append(self.row);self.row=None;self.cell=None
        if t=='table' and self.depth:self.depth-=1
    def handle_data(self,data):
        if self.depth==1 and self.cell is not None:self.cell[0].append(data)

def school_papers(html,term):
    parser=PaperTable();parser.feed(html);parser.close()
    aliases={'國文':'國文','國語文':'國文','英語':'英語','英文':'英語','數學':'數學','地理':'地理','歷史':'歷史',
             '公民':'公民','生物':'生物','理化':'理化','地科':'地球科學','自然':'自然','社會':'社會',
             '本土語':'本土語文','本土語文':'本土語文','健體':'健康與體育','科技':'科技','藝術':'藝術','綜合':'綜合活動'}
    term_url=term['url']; cid=parse_qs(urlsplit(term_url).query)['cid'][0]
    rows={}
    for tab in parser.tables:
        titles=[re.search(r'(1[01][0-9])學年度第([一二])學期',re.sub(r'\s+','',cell)) for row in tab[:3] for cell,_ in row]
        tags={(int(m[1]),m[2]) for m in titles if m}
        if tags!={(term['rocYear'],term['term'])}:continue
        width=0;columns={};rnd=None
        for row in tab:
            names=[re.sub(r'\s+','',c[0]) for c in row]
            if sum(x in aliases for x in names)>=3 and any('解答' in x for x in names):
                width=len(names);columns={i:aliases[x] for i,x in enumerate(names) if x in aliases};rnd=None;continue
            if not columns:continue
            if names and names[0] in {'第一次','第二次','第三次'}:rnd=names[0]
            if len(row) not in (width,width+1) or not rnd:continue
            offset=len(row)-width
            g=re.match(r'([一二三])年級試題',row[offset][0])
            if not g:continue
            for idx, subject in columns.items():
                label,links=row[idx+offset]
                if label.strip()!='下載' or len(links)!=1:continue
                u=urlsplit(urljoin(term_url,links[0]))
                if u.scheme!='https' or u.netloc!='www.cchs.kh.edu.tw' or u.query or u.fragment or not re.fullmatch(r'/ischool/wr/file/1/'+cid+r'/[a-fA-F0-9]{32}[.]pdf',u.path):continue
                title=f"國{g[1]}｜{rnd}段考｜{subject}"
                item=entry(title,'school_exam',term['publisher'],u.geturl(),term['rocYear'],term['yearBasis'],term['school'],term['term'],memo='單科試卷來源；未下載題本或匯入題目。',subject=subject)
                if item['id'] in rows and rows[item['id']]['title']!=title:raise ValueError('ambiguous paper')
                rows[item['id']]=item
    return list(rows.values())

def seeds():
    a=[entry(f'民國 {year} 年國中教育會考官方目錄','cap','國立臺灣師範大學心測中心',CAP,year,'calendar_year',rights='official_review',memo='在官方目錄切換指定年份；包含國文、英語、數學、社會、自然、寫作。題本、答案、聽力與圖文須分開核查。') for year in range(115,110,-1)]
    a.append(entry('國中部歷屆段考試題題庫','school_exam','臺中市立后綜高中教務處','https://hzsh.tc.edu.tw/p/412-1071-4027.php',school='臺中市立后綜高中國中部',memo='正式校網入口；不跟進網路硬碟，不猜年份。'))
    a.append(entry('段考歷屆試題','school_exam','臺北市立誠正國民中學','https://www.ccjh.tp.edu.tw/nss/p/546421',school='臺北市立誠正國民中學',memo='學校目錄；未逐卷核對。'))
    a.append(entry('會考模擬考服務','mock','康軒評量中心','https://exam.knsh.com.tw/',memo='只收出版社入口，不登入、不複製試題或解析。'))
    a.append(entry('會考自學資源','practice','TKBTV 雲端學習','https://www.tkbtv.com.tw/front/article/toArticleList.action?type=145',memo='補習／自學平台入口，只建立連結。'))
    a.append(entry('國中課程及互動練習','practice','均一教育平台','https://www.junyiacademy.org/',rights='license_review',memo='多數課程標示 CC BY-NC-SA 3.0 TW；商業使用、例外與個別題目須核查。'))
    a.extend([
        entry('國中部第二次段考試題與解答','school_exam','高雄市立鼓山高級中學教務處','https://www.kusjh.kh.edu.tw/side_content/1171',115,'school_year','高雄市立鼓山高中國中部','一',memo='官網列三個年級的試題，附解答；只索引，不存整卷。'),
        entry('第一次定期評量試題與解答','school_exam','新北市立五峰國民中學教務處','https://www.wfjh.ntpc.edu.tw/p/406-1000-12131,r77.php?Lang=zh-tw',115,'school_year','新北市立五峰國民中學','一',memo='官網公告第一學期第一次定期評量；只索引。'),
        entry('國中教育會考模擬測驗｜數學科','mock','桃園市政府','https://ws.tycg.gov.tw/Download.ashx?n=MTEy56ysMS005YaK5qih5pOs6ICDX%2BaVuOWtuOmhjOacrC5wZGY%3D&u=LzAwMS9VcGxvYWQvNjYvcmVsZmlsZS8xMDUzNS8xMTkwNDg0LzA1YTlhNTRlLWRjMzUtNGZiMC05N2EyLWRmNTQyMDRiYThkOC5wZGY%3D',112,'school_year',memo='市府公開題本連結；答案及逐題使用條件尚未核對。',subject='數學'),
        entry('國中教學與練習資源','practice','台中諾貝兒文理補習班','https://www.grow22.com/t_m_3.html',memo='補習班公開資源頁；年份及使用條件依個別資料核對。'),
    ])
    return a

def retained_papers(previous, current):
    fresh = {x['id'] for x in current}
    retained=[]
    for x in previous:
        if (x.get('id') not in fresh and x.get('publisher')=='高雄市立中正高中教務處'
                and x.get('category')=='school_exam' and x.get('subject') and x.get('rights')=='link_only'):
            u=urlsplit(x.get('url',''))
            if u.scheme=='https' and u.netloc=='www.cchs.kh.edu.tw' and not u.query and not u.fragment and re.fullmatch(r'/ischool/wr/file/1/[0-9]+/[a-fA-F0-9]{32}[.]pdf',u.path):
                retained.append({**x,'memo':'前輪已核實的單科試卷連結，本輪未再確認；僅供查閱，不匯入。'})
    return retained

def pull(url=INDEX):
    req=Request(url,headers={'User-Agent':'OPCExamIndex/1.0 (public catalogue only)','Accept':'text/html'})
    with build_opener(NoRedirect(),ProxyHandler({})).open(req,timeout=12) as r:
        if r.headers.get_content_type()!='text/html':raise ValueError('unexpected media type')
        html=r.read(MAX+1)
        if len(html)>MAX:raise ValueError('page exceeds limit')
    return html.decode('utf-8')

def main():
    p=argparse.ArgumentParser();p.add_argument('--output',type=Path,default=ROOT/'data/exam-catalog.json');p.add_argument('--fixture',type=Path);args=p.parse_args()
    rows=seeds(); status='checked'
    previous=[]
    if not args.fixture:
        for candidate in (args.output,ROOT/'data/exam-catalog.json'):
            if candidate.exists() and candidate.stat().st_size < MAX:
                past=json.loads(candidate.read_text(encoding='utf8'))
                if past.get('mode')=='checked':previous.extend(past['entries'])
    try:
        terms=school_catalog(args.fixture.read_text() if args.fixture else pull())
        rows+=terms
        if not args.fixture:
            for index in terms[:2]:
                try:papers=school_papers(pull(index['url']),index)
                except (OSError,ValueError):papers=[]
                if not papers:
                    index['memo']='目錄仍可查；內頁標示衝突、表格變動或未能核實，不標單科試卷。'
                else:rows+=papers
    except (OSError,ValueError,TimeoutError) as e:
        terms={}
        for x in previous:
            if (x.get('publisher')=='高雄市立中正高中教務處' and not x.get('subject')
                    and re.fullmatch(r'https://www[.]cchs[.]kh[.]edu[.]tw/ischool/publish_page/3/\?cid=[0-9]+',x.get('url',''))):
                terms[x['id']]={**x,'memo':'來源本輪無法連線；沿用前次核實的學期目錄，只供查閱。'}
        if not terms:
            print(f'No snapshot overwritten; index check failed: {type(e).__name__}',file=sys.stderr);return 1
        print(f'Source renewal incomplete: {type(e).__name__}; previous links marked',file=sys.stderr)
        rows+=terms.values()
    if not args.fixture:
        rows+=retained_papers({x['id']:x for x in previous}.values(),rows)
    assert len(rows)==len({r['id'] for r in rows})
    out=dict(version=1,generatedAt=datetime.now(TZ).isoformat(timespec='seconds'),mode='fixture' if args.fixture else status,entries=rows)
    with tempfile.NamedTemporaryFile(dir=args.output.parent,mode='w',encoding='utf8',delete=False) as f:
        json.dump(out,f,ensure_ascii=False,indent=2);f.write('\n')
    Path(f.name).replace(args.output)
    print(f'{len(rows)} source entries; no original question body fetched.')
    return 0
if __name__=='__main__':sys.exit(main())
