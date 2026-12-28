"""Local static preview with an API proxy, for testing the real passkey flow on localhost.

Start the service with EPIS_RP_ID=localhost and EPIS_ORIGINS=http://localhost:8765.
Then run: python3 tools/pwa/serve.py
"""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.request import Request, urlopen
from urllib.error import HTTPError

ROOT = Path(__file__).resolve().parents[2]

class Preview(SimpleHTTPRequestHandler):
    def proxy(self):
        headers = {k:v for k,v in self.headers.items() if k.lower() in ('authorization','content-type','origin')}
        data = self.rfile.read(int(self.headers.get('Content-Length','0'))) if self.command != 'GET' else None
        req = Request('http://127.0.0.1:9031/' + self.path.removeprefix('/epis-api/'),data=data,headers=headers,method=self.command)
        try:
            response = urlopen(req,timeout=20)
        except HTTPError as e:
            response = e
        self.send_response(response.status)
        self.send_header('Content-Type','application/json')
        self.send_header('Cache-Control','no-store')
        self.end_headers()
        self.wfile.write(response.read())

    def do_GET(self):
        if self.path.startswith('/epis-api/'):
            self.proxy()
        elif any(p.startswith('.') for p in self.path.split('/')) or self.path.startswith('/tools/'):
            self.send_error(404)
        else:
            super().do_GET()

    def do_POST(self):
        self.proxy() if self.path.startswith('/epis-api/') else self.send_error(404)

    do_DELETE = do_POST

    def log_message(self,fmt,*args):
        if len(args)>1 and str(args[1]) not in ('200','304'):
            super().log_message(fmt,*args)

if __name__ == '__main__':
    ThreadingHTTPServer(('127.0.0.1',8765),partial(Preview,directory=str(ROOT))).serve_forever()
