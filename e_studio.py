"""Local, stateless web editor for the FlowPortals optimizer."""

import argparse
import json
import logging
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

from u_studio import example, import_obj, optimize, prepare

WEB_ROOT = Path(__file__).resolve().parent / "studio"
TYPES = {
    ".html": "text/html",
    ".js": "text/javascript",
    ".svg": "image/svg+xml",
    ".css": "text/css",
    ".json": "application/json",
}
FILES = {
    f"/{file.name}": file
    for file in WEB_ROOT.iterdir()
    if file.suffix in TYPES and file.suffix != ".json" and file.is_file()
}
FILES["/"] = FILES["/index.html"]
# Same packaged maze maps as the static Vite build. No arbitrary client paths.
METRIC = WEB_ROOT.parent / "assets" / "metric"
for folder in (METRIC, METRIC / "parallel"):
    for path in folder.glob("*.json"):
        if path.is_file() and not path.is_symlink():
            FILES["/" + path.relative_to(WEB_ROOT.parent).as_posix()] = path
MAX_BODY = 1024 * 1024  # 256 KiB plus JSON escaping


def study(path, data):
    """The client sends plan data, never local filenames or paths."""
    if not isinstance(data, dict) or not data:
        raise ValueError("Expected a plan request.")
    options = data.get("settings")
    plan, connect = data.get("plan"), data.get("connect") is True
    if path == "/api/import":
        plan = import_obj(data.get("text"), data.get("name"))
        connect = True
    elif path == "/api/example":
        plan = example(data.get("index"))
        plan["name"] = data.get("name", plan["name"])
    elif path not in ("/api/prepare", "/api/optimize"):
        raise ValueError("Unknown editor action.")
    before = prepare(plan, options, connect=connect)
    if path != "/api/optimize":
        yield before
        return
    if before["message"]:
        raise ValueError(before["message"])
    yield {"before": before}
    yield from optimize(before["plan"], options)


def encode(record):
    return (json.dumps(record, allow_nan=False) + "\n").encode()


class StudioHandler(BaseHTTPRequestHandler):
    def _headers(self, status, mime, length=None):
        self.send_response(status)
        self.send_header("Content-Type", mime + "; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header(
            "Content-Security-Policy",
            "default-src 'self'; img-src 'self' data:; "
            "style-src 'self' 'unsafe-inline'; "
            "frame-ancestors 'none'; base-uri 'none'; object-src 'none'",
        )
        if length is not None:
            self.send_header("Content-Length", str(length))
        self.end_headers()

    def _local(self):
        port = self.server.server_port
        host = self.headers.get("Host")
        origin = self.headers.get("Origin")
        return host in {f"127.0.0.1:{port}", f"localhost:{port}"} and (
            not origin or origin == f"http://{host}"
        )

    def do_GET(self):
        if not self._local():
            return self.send_error(403)
        file = FILES.get(urlsplit(self.path).path)
        if not file:
            return self.send_error(404)
        body = file.read_bytes()
        self._headers(200, TYPES[file.suffix], len(body))
        self.wfile.write(body)

    def do_POST(self):
        if (
            not self._local()
            or self.headers.get_content_type() != "application/json"
        ):
            return self.send_error(403)
        streaming = False
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 < size <= MAX_BODY:
                raise ValueError(
                    "Missing or oversized plan. Use files up to 256 KB."
                )
            data = json.loads(self.rfile.read(size))
            records = study(self.path, data)
            first = encode(next(records))
            if self.path == "/api/optimize":
                streaming = True
                self._headers(200, "application/x-ndjson")
                self.wfile.write(first)
                # A disconnected browser stops the search on the next write.
                for record in records:
                    self.wfile.write(encode(record))
            else:
                self._headers(200, "application/json", len(first))
                self.wfile.write(first)
            return
        except (BrokenPipeError, ConnectionResetError):
            return
        except ValueError as exc:
            message, status = str(exc), 400
        except Exception:
            logging.getLogger(__name__).exception("Studio request failed")
            message, status = (
                "Unable to evaluate this plan. Check the walls and doors.",
                500,
            )
        body = encode({"error": message})
        if not streaming:
            self._headers(status, "application/json", len(body))
        self.wfile.write(body)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8765)
    args = parser.parse_args()
    with ThreadingHTTPServer(("127.0.0.1", args.port), StudioHandler) as server:
        print(
            f"FlowPortals: http://127.0.0.1:{server.server_port}/", flush=True
        )
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
