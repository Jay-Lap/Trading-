"""Optional X API v2 connector. No subscription writes during server startup."""
from pathlib import Path
from collections import deque
from datetime import datetime
from urllib.request import build_opener,HTTPRedirectHandler,Request
from urllib.error import HTTPError
import os,json,threading,re,time

people=json.loads(Path(__file__).with_name('people.json').read_text('utf8'))
handles=[x[0] for x in people]
for name in os.getenv('QD_X_ACCOUNTS','').split(','):
    name=name.strip().lstrip('@')
    if re.fullmatch('[a-zA-Z0-9_]{1,15}',name) and name.lower() not in {s.lower() for s in handles}:
        handles.append(name)
allowed={s.lower() for s in handles}
TAG='quantdesk15'
BASE='https://api.x.com/2/tweets/search/stream'
TOKEN=os.getenv('QD_X_BEARER','')
active=os.getenv('QD_X_STREAM')=='1' and bool(TOKEN)
state='waiting' if active else 'off'
seen=0
posts=deque(maxlen=150)
lock=threading.Lock()

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):
        return None

def xget(suffix,payload=None):
    req=Request(BASE+suffix,data=json.dumps(payload).encode() if payload else None,
                headers={'Authorization':'Bearer '+TOKEN,'Content-Type':'application/json','User-Agent':'QuantDesk15'})
    return build_opener(NoRedirect).open(req,timeout=80)
def rules():
    return [{'value':'('+' OR '.join('from:'+s for s in handles[i:i+12])+') -is:retweet',
             'tag':TAG} for i in range(0,len(handles),12)]
def accept(event):
    data=event.get('data') or {}
    user=next((u for u in event.get('includes',{}).get('users',[]) if u.get('id')==data.get('author_id')), {})
    handle=user.get('username','')
    pid=data.get('id','')
    if handle.lower() not in allowed or not re.fullmatch('[0-9]{1,25}',pid):return False
    if not any(r.get('tag')==TAG for r in event.get('matching_rules',[])):return False
    body=(data.get('note_tweet') or {}).get('text') or data.get('text')
    if not isinstance(body,str) or not body.strip() or any(r.get('type')=='retweeted' for r in data.get('referenced_tweets',[])):return False
    t=int(datetime.fromisoformat(data['created_at'].replace('Z','+00:00')).timestamp()*1000)
    if not 0<t<=(time.time()+30)*1000:return False
    with lock:
        if any(r['id']==pid for r in posts):return False
        posts.appendleft(dict(id=pid,handle=handle,text=body[:25000],t=t,name=user.get('name','')[:120]))
    return True
def listen():
    global state,seen
    delay=10
    while True:
        try:
            with xget('?tweet.fields=created_at,author_id,referenced_tweets,note_tweet&expansions=author_id&user.fields=name,username') as response:
                state='connected';seen=int(time.time()*1000)
                while True:
                    line=response.readline(1000000)
                    if not line:break
                    seen=int(time.time()*1000);delay=10
                    if not line.strip():continue
                    obj=json.loads(line)
                    if obj.get('errors') and not obj.get('data'):break
                    try:accept(obj)
                    except (ValueError,KeyError,AttributeError,TypeError):pass
            state='retry'
        except HTTPError as e:
            state='http'+str(e.code)
            if e.code in (400,401,402,403,404):return
            if e.code==429:delay=max(900,delay)
        except Exception:
            state='retry'
        time.sleep(delay);delay=min(900,2*delay)
def start():
    if active:threading.Thread(target=listen,daemon=True).start()
def snapshot():
    with lock:
        return {'state':state,'seen':seen,'accounts':handles,'posts':[x for x in posts if x['t']>=time.time()*1000-86400000]}
if __name__=='__main__':
    import sys
    desired=rules()
    if sys.argv[1:]!=['--add-rules']:
        print(json.dumps(desired,indent=2))
    else:
        if not TOKEN:raise SystemExit('QD_X_BEARER is missing.')
        with xget('/rules') as r:current=json.load(r)
        if current.get('errors') or current.get('meta',{}).get('next_token'):raise SystemExit('Review X rules in console.')
        existing={rule['value']:rule.get('tag') for rule in current.get('data',[])}
        new=[rule for rule in desired if rule['value'] not in existing]
        if any(existing.get(rule['value'],TAG)!=TAG for rule in desired):raise SystemExit('Matching rule owned by another integration.')
        if new:
            with xget('/rules',{'add':new}) as r:result=json.load(r)
            if result.get('errors') or len(result.get('data',[]))!=len(new):raise SystemExit('Check rule permissions or limits.')
        print('Rules added',len(new),'existing rules retained.')

# Optional on-demand public profile. It is a ranked sample and can be very old.
from email.utils import parsedate_to_datetime
from html import unescape
profile_cache={}
profile_lock=threading.Lock()
blocked_until=0

def parse_profile(handle,body):
    match=re.search(r'<script[^>]*\bid="__NEXT_DATA__"[^>]*>(.*?)</script>',body,re.S)
    if not match:return []
    entries=json.loads(match[1])['props']['pageProps']['timeline']['entries']
    items={}
    for row in entries:
        post=row.get('content',{}).get('tweet',{})
        author=post.get('user',{}).get('screen_name','')
        pid=post.get('id_str','')
        body=post.get('full_text') or post.get('text','')
        if not re.fullmatch(r'\d{1,25}',pid) or author.lower()!=handle.lower() or not body or body.startswith('RT @'):continue
        try:stamp=int(parsedate_to_datetime(post['created_at']).timestamp()*1000)
        except (KeyError,ValueError,TypeError):continue
        if stamp>time.time()*1000+30000:continue
        items[pid]=dict(id=pid,t=stamp,text=unescape(body)[:25000],handle=handle)
    return sorted(items.values(),key=lambda x:-x['t'])[:8]

def profile(handle):
    global blocked_until
    if not re.fullmatch('[A-Za-z0-9_]{1,15}',handle):return dict(state='invalid')
    if not profile_lock.acquire(timeout=1):return dict(state='busy')
    try:
        now=time.time()
        key=handle.lower()
        if key in profile_cache and now-profile_cache[key]['at']/1000<600:return profile_cache[key]
        if now<blocked_until:return dict(state='limited',seconds=int(blocked_until-now)+1)
        blocked_until=now+10
        req=Request('https://syndication.twitter.com/srv/timeline-profile/screen-name/'+handle+'?dnt=true&theme=dark',
                    headers={'User-Agent':'QuantDesk15 public profile reader'})
        with build_opener(NoRedirect).open(req,timeout=9) as r:
            body=r.read(4_000_000).decode('utf8','replace')
        rows=parse_profile(handle,body)
        if not rows:return dict(state='empty')
        out=dict(state='sample',at=int(time.time()*1000),rows=rows)
        if len(profile_cache)>=40:profile_cache.pop(next(iter(profile_cache)))
        profile_cache[key]=out
        return out
    except HTTPError as e:
        if e.code==429:
            wait=e.headers.get('Retry-After','')
            seconds=max(900,int(wait) if wait.isdigit() else 900)
            blocked_until=time.time()+seconds
            return dict(state='limited',seconds=seconds)
        return dict(state='unavailable')
    except Exception:return dict(state='unavailable')
    finally:profile_lock.release()

