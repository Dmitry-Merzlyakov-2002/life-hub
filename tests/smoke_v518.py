"""One bounded mobile smoke run with real module DOM and mocked missing assets/network.
Install playwright and provision Chromium first. No live credentials are used.
"""
import contextlib
import functools
import http.server
import json
from pathlib import Path
import signal
import threading
import time
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
RESULT = ROOT / "smoke_v518_result.json"
report = {"viewport": "360x800", "checks": [], "errors": []}
started = time.monotonic()
signal.signal(signal.SIGALRM, lambda *_: (_ for _ in ()).throw(TimeoutError("90 second smoke bound")))
signal.alarm(90)
class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *_): pass
server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(QuietHandler, directory=str(ROOT / "public")))
threading.Thread(target=server.serve_forever, daemon=True).start()
base = f"http://127.0.0.1:{server.server_port}"
def check(value, label):
    assert value, label
    report["checks"].append(label)
try:
    with sync_playwright() as p:
        executable = Path("/ms-playwright/chromium-1161/chrome-linux/chrome")
        options = {"headless": True, "args": ["--no-sandbox"]}
        if executable.exists(): options["executable_path"] = str(executable)
        browser = p.chromium.launch(**options)
        page = browser.new_page(viewport={"width":360,"height":800}, service_workers="block")
        page.set_default_timeout(6000)
        def fixture_network(route):
            from urllib.parse import urlparse, unquote
            url=route.request.url
            if not url.startswith(base+"/"):
                route.fulfill(status=200,content_type="application/json",body="{}")
                return
            path=ROOT / "public" / unquote(urlparse(url).path.lstrip("/"))
            if url != base+"/" and not path.is_file():
                route.fulfill(status=204,body="")
            else: route.fallback()
        page.route("**/*",fixture_network)
        page.on("pageerror", lambda e: report["errors"].append(str(e)))
        page.on("console", lambda m: report["errors"].append(m.text) if m.type == "error" else None)
        import re
        html = (ROOT / "public/index.html").read_text()
        html = re.sub(r"<script\b[^>]*>[\s\S]*?</script>", "", html, flags=re.I)
        html = re.sub(r'<link[^>]*(?:fonts\.css|preload|manifest|icon)[^>]*>', '', html, flags=re.I)
        page.route(base+"/",lambda route:route.fulfill(status=200,content_type="text/html",body=html))
        page.route("**/data/**", lambda route: route.fulfill(status=200,content_type="application/json",body="[]"))
        page.route("**/favicon.ico", lambda route: route.fulfill(status=204,body=""))
        page.goto(base+"/")
        page.evaluate("""async () => {
          localStorage.clear();localStorage.setItem('hub_daily_quote_pref',JSON.stringify('off'));
          const records=new Map();
          const storage={get:async(store,key)=>records.get(store+':'+key)||null,put:async(store,row)=>{records.set(store+':'+row.key,row);},all:async()=>[],getAll:async()=>[],delete:async()=>{},subscribe:()=>()=>{}};
          window.testApp={settings:{startView:'hub',theme:'rammstein',readingMode:'read'},storage,reader:{chapter:null},view:'library',notify:()=>{},updateSettings:async patch=>Object.assign(window.testApp.settings,patch)};
          document.documentElement.dataset.theme='rammstein';document.documentElement.dataset.mode='light';
          const ai=await import('./js/ai_tutor.js');window.testApp.aiTutor=ai.installAiTutor(window.testApp);
          await window.testApp.aiTutor.ready;await new Promise(r=>setTimeout(r,200));
          const hub=await import('./js/hub.js');window.testHub=hub.installHub(window.testApp);
          window.testHub.openSettings();
        }""")
        check(page.locator("button.ai-check-keys").count()==1,"One unified key-check button")
        check(page.locator("button").filter(has_text="Проверить ключи и модели").count()==0,"No duplicate diagnostic button")
        page.locator('[data-testid="hub-fontFamily"]').select_option("editorial")
        page.locator('[data-testid="hub-fontScale"]').select_option("lg")
        check(page.evaluate("document.documentElement.dataset.font==='editorial' && document.documentElement.dataset.fontScale==='lg'"),"Hub typography selectors apply root attributes")
        page.evaluate("document.querySelectorAll('dialog[open]').forEach(d=>d.close());window.testHub.destroy();")
        page.evaluate("""async()=>{
          const host=document.createElement('main');host.id='smoke-host';host.style.cssText='position:fixed;inset:0;height:800px;background:white;z-index:9999';document.body.append(host);
          const news=await import('./js/modules/news.js');
          localStorage.setItem(news.NEWS_LS,JSON.stringify(news.NEWS_SPHERE_IDS.map((id,i)=>({id:'smoke'+i,sphereId:id,title:'Новость '+i,summary:'Начало новости.',details:'Начало новости. Продолжение с фактами.',url:'https://example.com/'+i,publishedAt:new Date().toISOString(),origin:'live-feed'}))));
          for(const name of ['news','planner','notes']){const link=document.createElement('link');link.rel='stylesheet';link.href='./css/modules/'+name+'.css';document.head.append(link);}
          await news.mount(host,{app:window.testApp});window.smokeModule=news;
        }""")
        page.locator('[data-testid="news-sphere-all"]').click()
        page.wait_for_timeout(200)
        height=page.locator('.news-spheres').evaluate('(e)=>e.getBoundingClientRect().height')
        check(height>=36,f"Sphere pills not squashed: {height}px")
        check(page.locator('.news-card').count()==10,"All mode shows ten sphere cards")
        page.locator('[data-testid="news-details"] summary').first.click()
        page.wait_for_timeout(100)
        check(page.locator('.news-card').first.evaluate("e=>e.innerText.split('Начало новости.').length-1===1"),"Expanded card has no repeated preview")
        page.locator('[data-testid="news-settings"]').click()
        check(page.locator('[data-sphere-toggle]').count()==10,"News sheet has ten sphere switches")
        check(page.locator('[data-pref="horizon"]').count()==1 and page.locator('[data-pref="fontFamily"]').count()==1,"News horizon and font controls present")
        def sheet_fits(module):
            check(page.locator(f'[data-testid="{module}-settings-sheet"]').evaluate("e=>e.scrollWidth<=e.clientWidth && e.getBoundingClientRect().width<=360 && e.getBoundingClientRect().height<=800 && e.querySelector('.module-settings-body').scrollWidth<=e.querySelector('.module-settings-body').clientWidth"),module+" settings: no horizontal/clipped modal overflow")
            page.locator(f'[data-testid="{module}-settings-sheet"]').get_by_role('button',name='Закрыть',exact=True).click()
        sheet_fits('news')
        for module in ['planner','notes']:
            page.evaluate("""async(name)=>{window.smokeModule.unmount();const mod=await import('./js/modules/'+name+'.js');await mod.mount(document.querySelector('#smoke-host'),{app:window.testApp});window.smokeModule=mod;}""",module)
            page.locator(f'[data-testid="{module}-settings"]').click()
            sheet_fits(module)
        check(len(report['errors'])==0,'Zero console/page errors')
        browser.close()
    report['passed']=True
except Exception as error:
    report['passed']=False
    report['failure']=str(error)
finally:
    report['seconds']=round(time.monotonic()-started,2)
    RESULT.write_text(json.dumps(report,ensure_ascii=False,indent=2))
    server.shutdown()
    signal.alarm(0)
print(json.dumps(report,ensure_ascii=False))
raise SystemExit(0 if report.get('passed') else 1)
