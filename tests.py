"""Browser checks; intercept every non-local request: no real OAuth, key, or Pollen."""
import base64, hashlib, functools, json, os, threading
from pathlib import Path
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit, parse_qs, urlencode
from playwright.sync_api import sync_playwright, expect

ROOT=Path(__file__).resolve().parent
MODEL='openai/text-embedding-3-small'
MOCK='sk_mock_no_access'
class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *_): pass
server=ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Quiet,directory=str(ROOT)))
threading.Thread(target=server.serve_forever,daemon=True).start()
URL=f'http://127.0.0.1:{server.server_port}/'
checks=0
def check(cond,name):
    global checks
    assert cond,name
    checks+=1;print('PASS',name,flush=True)

def idle(page):
    expect(page.locator('#guess-form')).to_have_attribute('aria-busy','false',timeout=10000)

with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get('TEST_CHROMIUM'),args=['--no-sandbox','--disable-dev-shm-usage'])
    context=browser.new_context(viewport={'width':1440,'height':1000})
    page=context.new_page()
    calls=[];auth={};held=[];unexpected=[];errors=[];policy={'paid':False,'status':200,'shape':'ok','slow':False,'endpoint':True}
    page.on('pageerror',lambda e: errors.append(str(e)))
    def external(route):
        r=route.request;u=urlsplit(r.url)
        if u.hostname=='127.0.0.1':route.continue_();return
        if r.method=='OPTIONS':
            route.fulfill(status=204,headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Methods':'GET,POST,OPTIONS','Access-Control-Allow-Headers':'Authorization,Content-Type'});return
        if u.hostname=='enter.pollinations.ai' and u.path=='/authorize':
            auth.update({k:v[0] for k,v in parse_qs(u.query).items()})
            route.fulfill(status=200,content_type='text/html',body='<h1>Mock authorization</h1>');return
        if u.hostname=='enter.pollinations.ai' and u.path=='/api/oauth/token':
            a={k:v[0] for k,v in parse_qs(r.post_data).items()};auth['exchange']=a
            digest=base64.urlsafe_b64encode(hashlib.sha256(a['code_verifier'].encode()).digest()).decode().rstrip('=')
            assert digest==auth['code_challenge'] and a['grant_type']=='authorization_code' and a['redirect_uri']==URL
            route.fulfill(status=200,json={'access_token':MOCK,'expires_in':600},headers={'Access-Control-Allow-Origin':'*'});return
        if u.hostname=='gen.pollinations.ai' and u.path=='/v1/models':
            calls.append(('catalog',None))
            route.fulfill(status=200,json={'data':[{'id':MODEL,'paid_only':policy['paid'],'category':'embedding','input_modalities':['text'],'output_modalities':['embedding'],'supported_endpoints':['/v1/embeddings'] if policy['endpoint'] else [],'health':{'listed':True}}]},headers={'Access-Control-Allow-Origin':'*'});return
        if u.hostname=='gen.pollinations.ai' and u.path=='/v1/embeddings':
            body=r.post_data_json;calls.append(('embedding',body))
            assert r.headers['authorization']=='Bearer '+MOCK and body['model']==MODEL and body['encoding_format']=='float' and len(body['input'])==3
            if policy['slow']:held.append(route);return
            if policy['status']!=200:
                route.fulfill(status=policy['status'],json={'error':'mock problem'},headers={'Access-Control-Allow-Origin':'*'});return
            vector=[.6,.8,0]
            if policy['shape']=='zero':vector=[0,0,0]
            data=[{'index':2,'embedding':[0,1,0]}, {'index':0,'embedding':[1,0,0]}, {'index':1 if policy['shape']!='duplicate' else 0,'embedding':vector}]
            route.fulfill(status=200,json={'data':data},headers={'Access-Control-Allow-Origin':'*'});return
        unexpected.append(r.url);route.abort()
    context.route('**/*',external)
    page.goto(URL)
    expect(page.locator('#mode-label')).to_have_text('Practice · authored scores')
    check(not calls,'practice initial page sends zero API requests')
    check(page.evaluate('document.documentElement.scrollWidth <= innerWidth'),'desktop no horizontal overflow')
    page.locator('#submit').click();expect(page.locator('#notice')).to_contain_text('Choose a practice word')
    page.get_by_role('button',name='rhythm',exact=True).focus()
    page.keyboard.press('Enter')
    expect(page.get_by_role('button',name='rhythm',exact=True)).to_have_attribute('aria-pressed','true')
    page.locator('#submit').click();expect(page.locator('#score')).to_have_text('72')
    check(page.locator('#score-explain').inner_text().startswith('Authored sample'),'practice is explicitly authored; exact harmonic score')
    check(page.get_by_role('button',name='rhythm',exact=True).is_disabled(),'duplicate practice guess disabled')
    page.screenshot(path=str(ROOT/'bridgewords-desktop.png'),full_page=True)
    page.set_viewport_size({'width':390,'height':844});page.screenshot(path=str(ROOT/'bridgewords-mobile.png'),full_page=True)
    check(page.evaluate('document.documentElement.scrollWidth <= innerWidth'),'mobile no horizontal overflow')
    page.set_viewport_size({'width':320,'height':780})
    check(page.evaluate('document.documentElement.scrollWidth <= innerWidth'),'compact 320px layout no horizontal overflow')
    check(page.locator('#quest-guide').is_visible(),'Quest-only consent guidance visible on compact screens')
    page.set_viewport_size({'width':1440,'height':1000})
    page.get_by_role('button',name='wave',exact=True).click();page.locator('#submit').click()
    expect(page.locator('#attempt-label')).to_have_text('No attempts left')
    check(page.locator('#submit').is_disabled(),'two-attempt limit blocks further requests')
    check(page.locator('#total').inner_text()=='72','round retains its best score')
    for word in ['greenhouse','satellite','postcard','sunset']:
        page.locator('#next').click()
        page.get_by_role('button',name=word,exact=True).click()
        page.locator('#submit').click()
    page.locator('#next').click();expect(page.locator('#game-title')).to_have_text('Crossing complete')
    check(not calls and int(page.locator('#total').inner_text())>250,'all five practice rounds and final total work offline')
    page.locator('#next').click();expect(page.locator('#game-title')).to_have_text('Round 1 of 5')
    check(page.locator('#total').inner_text()=='0','play again resets score')
    page.locator('#live').click();page.locator('#guess').fill('rhythm');page.locator('#submit').click()
    expect(page.locator('#notice')).to_contain_text('Connect Pollinations first')
    check(not calls,'signed-out live play blocked with no requests')
    page.locator('#connect').click();expect(page.get_by_role('heading',name='Mock authorization')).to_be_visible()
    check(auth.get('models')==MODEL and auth.get('response_type')=='code' and auth.get('code_challenge_method')=='S256' and auth.get('budget')=='1' and auth.get('expiry')=='7' and 'client_id' not in auth,'OAuth scoped single embedding model, budget, expiry and PKCE')
    page.goto(URL+'?'+urlencode({'code':'mock','state':auth['state']}))
    expect(page.locator('#connect')).to_have_text('Disconnect')
    check(page.url==URL and 'exchange' in auth and page.locator('#live').get_attribute('aria-pressed')=='true','valid callback cleans URL and switches to live without generation')
    check(not calls,'OAuth callback never triggers an embedding request')
    page.locator('#guess').fill('oCeAn');page.locator('#submit').click();expect(page.locator('#notice')).to_contain_text('different bridge word')
    check(not calls,'anchor guess rejected before API')
    page.locator('#guess').fill('rhythm');page.locator('#submit').click();idle(page)
    expect(page.locator('#score')).to_have_text('69')
    check([c[0] for c in calls]==['catalog','embedding'] and calls[1][1]['input']==['Ocean','rhythm','Music'],'exact one batched embedding POST per guess')
    check(page.locator('#meter-a').inner_text()=='0.60' and page.locator('#meter-b').inner_text()=='0.80','out-of-order index parsing and real vector cosine math')
    check('Actual embedding cosine' in page.locator('#score-explain').inner_text(),'live numbers correctly identified')
    page.screenshot(path=str(ROOT/'bridgewords-live-mock.png'),full_page=True)
    calls.clear();page.locator('#guess').fill('Rhythm');page.locator('#submit').click();expect(page.locator('#notice')).to_contain_text('different bridge word')
    check(not calls,'live duplicate guess blocked case-insensitively')
    page.locator('#guess').fill('wave');policy['paid']=True;page.locator('#submit').click();idle(page)
    expect(page.locator('#notice')).to_contain_text('no longer verified Quest-eligible')
    check([c[0] for c in calls]==['catalog'] and page.locator('#attempt-label').inner_text()=='One attempt left','paid-only flag blocks POST and preserves attempts')
    calls.clear();policy['paid']=False;policy['endpoint']=False;page.locator('#submit').click();idle(page)
    check([c[0] for c in calls]==['catalog'],'missing endpoint blocks POST')
    calls.clear();policy['endpoint']=True;policy['shape']='duplicate';page.locator('#submit').click();idle(page)
    expect(page.locator('#notice')).to_contain_text('invalid embedding indices')
    check(len(calls)==2 and page.locator('#score').inner_text()=='69' and page.locator('#attempt-label').inner_text()=='One attempt left','malformed duplicate index preserves prior score, no retry')
    calls.clear();policy['shape']='zero';page.locator('#submit').click();idle(page)
    expect(page.locator('#notice')).to_contain_text('invalid vector')
    check(len(calls)==2,'zero vector rejected without hidden retry')
    calls.clear();policy['shape']='ok';policy['status']=429;page.locator('#submit').click();idle(page)
    expect(page.locator('#notice')).to_contain_text('rate-limited')
    check(len(calls)==2,'HTTP 429 handled with no hidden retry')
    calls.clear();policy['status']=200;policy['slow']=True
    page.set_viewport_size({'width':390,'height':844});page.locator('#submit').click()
    expect(page.locator('#stop')).to_be_visible()
    check(page.evaluate('document.documentElement.scrollWidth <= innerWidth'),'mobile live loading state no horizontal overflow')
    page.locator('#stop').click();idle(page);expect(page.locator('#notice')).to_contain_text('Stopped')
    check(page.locator('#attempt-label').inner_text()=='One attempt left','cancel does not record a score')
    for pending in held:
        try: pending.abort()
        except Exception: pass
    held.clear();policy['slow']=False
    calls.clear();page.locator('#submit').click();idle(page)
    expect(page.locator('#attempt-label')).to_have_text('No attempts left')
    check(len(calls)==2,'explicit retry succeeds without hidden extra request')
    page.locator('#connect').click();expect(page.locator('#connect')).to_have_text('Connect Pollinations')
    check(page.evaluate("sessionStorage.getItem('bridgewords.v1.token')") is None,'disconnect clears tab token')
    auth.clear();page.locator('#connect').click();expect(page.get_by_role('heading',name='Mock authorization')).to_be_visible()
    page.goto(URL+'?'+urlencode({'code':'mock','state':'wrong'}))
    expect(page.locator('#notice')).to_contain_text('did not match')
    check('exchange' not in auth,'wrong state never exchanges OAuth code')
    check(not unexpected and not errors,'no unexpected requests or uncaught JS errors')
    browser.close()
server.shutdown()
print(f'{checks} browser checks passed')
