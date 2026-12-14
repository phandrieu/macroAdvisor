from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit

from .workshop import encode_snapshot

ROUTE = "/api/workshop.json"


def create_api_server(snapshot, port):
    payload = encode_snapshot(snapshot)

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            self.serve_snapshot()

        def do_HEAD(self):
            self.serve_snapshot()

        def do_POST(self):
            self.serve_snapshot()

        do_PUT = do_PATCH = do_DELETE = do_OPTIONS = do_POST

        def serve_snapshot(self):
            if urlsplit(self.path).path != ROUTE:
                self.reply(404, b'{"error":"Ressource introuvable"}')
            elif self.command in ("GET", "HEAD"):
                self.reply(200, payload)
            else:
                self.reply(405, b"", allow="GET, HEAD")

        def reply(self, status, body, allow=None):
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            if allow:
                self.send_header("Allow", allow)
            self.end_headers()
            if self.command != "HEAD":
                self.wfile.write(body)

    return ThreadingHTTPServer(("127.0.0.1", port), Handler)
