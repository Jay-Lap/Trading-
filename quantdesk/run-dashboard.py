"""One container, one public dashboard. The data service is bound to loopback only."""
import os,signal,subprocess,sys,time,socket
from pathlib import Path
base=Path(__file__).resolve().parent
root=base.parent  # repo root (quantdesk/ sits next to src/)
if not os.getenv('DASHBOARD_BUCKET_PREFIX') and len(sys.argv)!=2:
    raise SystemExit('Specify the existing bucket prefix or an explicit local record directory.')
if not os.getenv('DASHBOARD_BUCKET_PREFIX') and len(os.getenv('DASHBOARD_PASSWORD',''))<8:
    raise SystemExit('Set the existing dashboard password outside the code.')
if os.environ.get('QD_ENABLED','0')!='1':
    os.chdir(root)
    os.execvp('node',['node','src/dashboard.js',*sys.argv[1:]])
children=[]
def stop(*_):
    for p in children:
        if p.poll() is None:p.terminate()
def done(*_):
    raise SystemExit(0)
signal.signal(signal.SIGTERM,done)
signal.signal(signal.SIGINT,done)
try:
    env={k:v for k,v in os.environ.items() if k in ('PATH','LANG','HOME','SYSTEMROOT','SSL_CERT_FILE','SSL_CERT_DIR','QD_X_STREAM','QD_X_BEARER','QD_X_ACCOUNTS','QD_KRX_KEY')}
    child=subprocess.Popen([sys.executable,str(base/'serve.py'),'--companion'],env=env,cwd=base)
    children.append(child)
    for _ in range(100):
        if child.poll() is not None:raise SystemExit('Local companion stopped.')
        try:
            with socket.create_connection(('127.0.0.1',8765),timeout=.2):break
        except OSError:time.sleep(.1)
    else:raise SystemExit('Local companion timeout.')
    node_env={k:v for k,v in os.environ.items() if k!='QD_KRX_KEY' and not k.startswith('QD_X_')}
    children.append(subprocess.Popen(['node','src/dashboard.js',*sys.argv[1:]],cwd=root,env=node_env))
    while all(p.poll() is None for p in children):time.sleep(.5)
    raise SystemExit(1)
finally:
    stop()
    for p in children:
        try:p.wait(timeout=4)
        except subprocess.TimeoutExpired:p.kill()
