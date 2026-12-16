"""Rebuild the local HTML from reviewed source and archive CSVs."""
import json, sys, re
from pathlib import Path
root=Path(__file__).parent
source=Path(sys.argv[1]) if len(sys.argv)>1 else root/'data'
out=Path(sys.argv[2]) if len(sys.argv)>2 else root/'QuantDesk.html'
items={}
for pattern in ('SOL','BTC','ETH','*'):
    for f in sorted(source.glob(pattern+'USDT_4h_*.csv')):
        s=f.name.split('USDT_4h_')[0]
        if not re.fullmatch('[A-Z0-9]{2,18}',s):continue
        items[s]=f.read_text(encoding='utf-8-sig')
assert {'SOL','BTC','ETH'}<=set(items)
s=(root/'template.html').read_text(encoding='utf8')
for token,file in [('STYLE','style.css'),('ENGINE','engine.js'),('FEED','feed.js'),('LIVE','live.js'),('FACTORS','factors.js'),('BOARD','board.js'),('RISKLAB','risklab.js'),('BARRA','barra.js'),('DESK','desk.js'),('QUANT','quant.js'),('RADAR','radar.js'),('TERMINAL','terminal.js'),('PRODUCTS','products.js'),('GUIDE','guide.js'),('UI','ui.js'),('CMD','cmd.js')]:
    s=s.replace('/*'+token+'*/',(root/file).read_text(encoding='utf8'))
s=s.replace('__REF__',json.dumps((root/'reference.csv').read_text(encoding='utf8')).replace('<',r'\u003c'))
for token,name in [('__STOCKS__','securities.json'),('__PEOPLE__','people.json')]:
    s=s.replace(token,(root/name).read_text(encoding='utf8').replace('<',r'\u003c'))
s=s.replace('__INTEL__',(root/'intel.json').read_text(encoding='utf8').replace('<',r'\u003c'))
out.write_text(s.replace('__DATA__',json.dumps(items).replace('<',r'\u003c')),encoding='utf8')
print(out,out.stat().st_size,'bytes')
