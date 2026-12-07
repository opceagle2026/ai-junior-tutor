import unittest
from collect import entry,retained_papers,school_catalog,school_papers,seeds
class CatalogTests(unittest.TestCase):
    def setUp(self):
        self.t=school_catalog('<a href="?cid=3476">114學年度第二學期</a>')[0]
    def test_term_and_dedup(self):
        x=school_catalog('<a href="?cid=11">108學年度第一學期</a><a href="?cid=11">108學年度第一學期</a><a href="https://elsewhere.example/ischool/publish_page/3/?cid=9">115學年度第一學期</a>')
        self.assertEqual([(i['rocYear'],i['term']) for i in x],[(108,'一')])
    def test_conflicting_term_links(self):
        with self.assertRaises(ValueError):
            school_catalog('<a href="?cid=11">114學年度第一學期</a><a href="?cid=12">114學年度第一學期</a>')
    def test_supported_papers_and_held_year(self):
        u='/ischool/wr/file/1/3476/'+'a'*32+'.pdf'
        html=f'<table><tr><td>114學年度第二學期定期考查試卷</td></tr><tr><td>科目</td><td>國文</td><td>數學</td><td>社會</td><td>全科解答</td></tr><tr><td>第一次</td><td>一年級試題</td><td><a href="{u}">下載</a></td><td><a href="https://elsewhere.example{u}">下載</a></td><td></td><td><a href="{u}">解答1</a></td></tr></table>'
        r=school_papers(html,self.t)
        self.assertEqual([(x['rocYear'],x['term'],x['subject'],x['rights']) for x in r],[(114,'二','國文','link_only')])
        self.assertEqual(school_papers(html.replace('第二學期','第一學期'),self.t),[])
        self.assertEqual(school_papers(html.replace(u,u.replace('/3476/','/999/')),self.t),[])
    def test_national_has_no_school(self):
        r=[s for s in seeds() if s['category']=='cap']
        self.assertEqual([x['rocYear'] for x in r],[115,114,113,112,111])
        self.assertTrue(all(x['school'] is None for x in r))
    def test_previously_verified_paper_is_kept_and_marked(self):
        url='https://www.cchs.kh.edu.tw/ischool/wr/file/1/3476/'+'a'*32+'.pdf'
        saved=entry('國一國文','school_exam','高雄市立中正高中教務處',url,114,'school_year',subject='國文')
        self.assertEqual(retained_papers([saved],[saved]),[])
        self.assertEqual(retained_papers([{**saved,'url':url.replace('www.cchs.kh.edu.tw','other.example')}],[]),[])
        cached=retained_papers([saved],[]);self.assertEqual(len(cached),1)
        self.assertIn('本輪未再確認',cached[0]['memo']);self.assertEqual(cached[0]['id'],saved['id'])
if __name__=='__main__':unittest.main()
