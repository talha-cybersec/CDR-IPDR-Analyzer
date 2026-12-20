import os
import sys
import webbrowser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

PORT = 5173
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "site")


class Handler(SimpleHTTPRequestHandler):
    extensions_map = {
        **SimpleHTTPRequestHandler.extensions_map,
        ".js": "text/javascript",
        ".css": "text/css",
        ".svg": "image/svg+xml",
        ".csv": "text/csv",
        ".html": "text/html",
    }

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def send_head(self):
        path = self.translate_path(self.path)
        if not os.path.isfile(path) and "." not in os.path.basename(path):
            self.path = "/index.html"
        return super().send_head()

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()


class Server(ThreadingHTTPServer):
    allow_reuse_address = os.name != "nt"


url = f"http://localhost:{PORT}"
try:
    server = Server(("127.0.0.1", PORT), Handler)
except OSError:
    print(f"Port {PORT} is already in use. The app may already be running: {url}")
    webbrowser.open(url)
    sys.exit(1)

print(f"CDR / IPDR Analyzer is running at {url}")
print("Keep this window open. Close it to stop the app.")
webbrowser.open(url)
try:
    server.serve_forever()
except KeyboardInterrupt:
    pass
