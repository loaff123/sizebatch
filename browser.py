"""Run the same interaction tests on a staged project subpath and the published site."""
import argparse
import subprocess
import json
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import shutil
import sys
import tempfile
from threading import Thread
from urllib.request import urlopen
from playwright.sync_api import sync_playwright, expect

sys.path.insert(0, str(Path(__file__).resolve().parent))
from release import WEB, ROOT, get
from reference import check as exact, check_witness


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self,*args):
        pass


def check(browser,url,w,h,out):
    errors=[]
    seen=set()

    def open_page():
        page=browser.new_page(viewport=dict(width=w,height=h),has_touch=w<=390)
        page.set_default_timeout(10000)
        page.on('pageerror',lambda e:errors.append(str(e)))
        page.on('console',lambda m:errors.append(m.text) if m.type in ('warning','error') else None)
        page.on('requestfailed',lambda r:errors.append(r.url) if r.failure!='net::ERR_ABORTED' else None)
        page.on('response',lambda r:seen.add(r.url) if r.ok or r.status==304 else errors.append(str(r.status)))
        return page,page.locator

    page,L=open_page()

    def click(id):
        L('#'+id).click()

    def layout():
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
        assert not errors,errors

    launch=json.loads(get('examples/launch.json'))

    def download(id):
        with page.expect_download() as d:
            click(id)
        return d.value.path().read_bytes()

    def validate(job,cap,rank,small=False):
        case=download('file')
        assert json.loads(case)==job
        data=download('json')
        report=json.loads(data)
        assert report['job']==job
        if small:
            exact(report)
        else:
            check_witness(report)
        with tempfile.TemporaryDirectory() as d:
            inp=Path(d)/'input.json'
            inp.write_text(json.dumps(job,sort_keys=True))
            args=['node','cli.mjs']
            assert data==subprocess.check_output(args+['plan',str(inp)],cwd=ROOT)
            csv=download('csv')
            assert csv==subprocess.check_output(args+['csv',str(inp),str(cap),str(rank)],cwd=ROOT)
            assert len(csv.splitlines())==1+len(job['stores'])*len(job['low'])
        layout()

    def ready():
        expect(L('#title')).to_have_text('Size mix planner')
        expect(L('#stats b').first).to_have_text('27')
        expect(L('#jump')).to_have_text('Plan 1 / 2')
        expect(L('#packs .pack')).to_have_count(3)
        expect(L('#links .sometimes').first).to_contain_text('1 / 2')
        expect(L('#table tbody tr')).to_have_count(10)
        layout()

    def snap(lang):
        page.evaluate('scrollTo(0,0)')
        page.mouse.move(0,0)
        page.screenshot(path=out/f'{lang}-{w}.png',full_page=True)

    page.goto(url,wait_until='networkidle')
    ready()
    snap('en')
    validate(launch,3,1)
    seventh=L('#table tbody tr').nth(6).locator('td').first
    expect(seventh).to_have_text('B')
    L('#next').press('Enter')
    expect(seventh).to_have_text('A')
    expect(L('#next')).to_be_disabled()
    validate(launch,3,2)
    L('#back').press('Space')
    click('jump')
    L('#rank').fill('3')
    click('go')
    expect(L('#rankError')).to_be_visible()
    L('#rank').fill('2')
    L('#rank').press('Enter')
    expect(seventh).to_have_text('A')
    L('#store').select_option('0')
    expect(L('#links .always').first).to_contain_text('Store 2')
    L('button[value="5"]').press('Enter')
    expect(L('#stats b').first).to_have_text('24')
    expect(L('#packs .pack')).to_have_count(4)
    L('button[value="3"]').click()
    L('#store').select_option('6')
    click('lang')
    expect(L('html')).to_have_attribute('lang','zh-Hans')
    expect(L('#title')).to_have_text('服装配码规划')
    layout()
    snap('zh')
    click('help')
    expect(L('#guide')).to_be_visible()
    page.keyboard.press('Escape')
    click('lang')
    L('#sample').select_option('basics')
    expect(L('#stats b').first).to_have_text('11')
    L('button[value="4"]').click()
    click('next')
    validate(json.loads(get('examples/basics.json')),4,2,True)
    click('edit')
    L('#units').fill('0')
    click('apply')
    expect(L('#invalid')).to_be_visible()
    L('#load').set_input_files(ROOT/'evidence/damaged.json')
    expect(L('#invalid')).to_contain_text('Invalid input')
    L('#load').set_input_files(ROOT/'examples/launch.json')
    expect(L('#batch')).to_have_value('6')
    L('#batch').fill('33')
    click('apply')
    expect(L('#stats b').first).to_have_text('52')
    validate(dict(launch,batch=33),3,1)
    click('edit')
    stress=json.loads(get('evidence/benchmark.json'))['stress'][1]
    big=stress['job']
    L('#load').set_input_files(dict(name='big.json',mimeType='application/json',buffer=json.dumps(big).encode()))
    expect(L('#units')).to_have_value('48')
    click('apply')
    L('button[value="6"]').click()
    click('jump')
    expect(L('#range')).to_contain_text(stress['count'])
    L('#rank').fill(stress['count'])
    click('go')
    expect(L('#next')).to_be_disabled()
    expect(L('#packs .pack')).to_have_count(6)
    validate(big,6,stress['count'])
    click('lang')
    layout()
    for j,coverage in [
            (dict(units=48,batch=1,cap=1,low=[48,0],high=[48,0],stores=[[100,4800,1],[100,4800,0]]),'＜100%'),
            (dict(units=1,batch=1,cap=6,low=[0]*8,high=[1]*8,stores=[[1]+[10000]*8]*14),'＞0%')]:
        click('edit')
        L('#load').set_input_files(dict(name='edge.json',mimeType='application/json',buffer=json.dumps(j).encode()))
        expect(L('#stores')).to_have_value('\n'.join(','.join(map(str,row)) for row in j['stores']))
        click('apply')
        expect(L('#stats b').last).to_have_text(coverage)
        assert L('.cap').evaluate_all('xs=>xs.every(x=>x.scrollWidth<=x.clientWidth)')
        layout()
    page.reload(wait_until='networkidle')
    ready()
    assert all(url+f in seen for f in WEB if f not in ('.nojekyll','LICENSE','index.html'))
    assert all(u.startswith(url) for u in seen),seen
    assert not errors,errors
    page.close()
    print('PASS',w,h,'EN ZH, keyboard, limits, ties, ranks, pairs, dispatch, examples, imports, downloads, stress, reload, console',flush=True)

def main():
    ap=argparse.ArgumentParser()
    ap.add_argument('output',type=Path)
    ap.add_argument('--live',action='store_true')
    args=ap.parse_args()
    args.output.mkdir(parents=True,exist_ok=False)
    with tempfile.TemporaryDirectory() as temp, sync_playwright() as pw:
        if args.live:
            url='https://loaff123.github.io/sizebatch/'
        else:
            stage=Path(temp)/'sizebatch'
            stage.mkdir()
            for f in WEB:
                (stage/f).parent.mkdir(exist_ok=True,parents=True)
                shutil.copyfile(ROOT/f,stage/f)
            srv=ThreadingHTTPServer(('127.0.0.1',0),lambda *a:Quiet(*a,directory=temp))
            Thread(target=srv.serve_forever,daemon=True).start()
            url=f'http://127.0.0.1:{srv.server_port}/sizebatch/'
        for f in WEB:
            if f!='.nojekyll':
                with urlopen(url+('' if f=='index.html' else f),timeout=25) as r:
                    assert r.read()==get(f),f
        browser=pw.chromium.launch(executable_path=shutil.which('chromium'))
        if not args.live:
            p=browser.new_page()
            p.route('**/examples/launch.json',lambda route:route.fulfill(status=200,body='broken'))
            p.goto(url)
            expect(p.locator("#error")).to_contain_text("Examples unavailable")
            expect(p.locator('#edit')).to_be_disabled()

            p.unroute('**/examples/launch.json')
            p.reload()
            expect(p.locator('#stats')).to_contain_text('27')
            p.close()
        print(url,browser.version,flush=True)
        for w,h in [(1366,900),(390,844),(320,720),(768,1024)]:
            check(browser,url,w,h,args.output)
        browser.close()
        if not args.live:
            srv.shutdown()
            srv.server_close()


if __name__=='__main__':
    main()
