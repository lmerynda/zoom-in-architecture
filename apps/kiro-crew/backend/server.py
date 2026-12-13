"""Kiro Crew app backend for zoom-in-architecture.

Serves the Architecture page through the gateway's reverse proxy
(``/apps/zoom-architecture/api/*`` arrives here as ``/api/*``). Stdlib only:
Kiro Crew copies the app into its data home and runs this file on the gateway's
own Python.

It never reads a mapped project. Maps come from where zoom-in-architecture keeps
them: the viewer service (``/models/index.json`` and ``/models/<name>.json``)
when it answers, or else the stored copies in a zoom-in-architecture checkout
(``spike/public/models/``), the same files that service serves. Both locations
are page settings in ``data/config.json`` (``data/`` survives app updates);
nothing here assumes a port or a folder.

Every ``/api`` request must carry a valid gateway proxy signature; only
``/health`` is unsigned.
"""

from __future__ import annotations

import atexit
import hashlib
import hmac
import json
import os
import re
import shutil
import subprocess
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.error import URLError
from urllib.parse import unquote, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

APP_ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = APP_ROOT / "data"
MAX_SKEW_SECONDS = 60
MAX_BODY_BYTES = 16 * 1024
# A model is the viewer's whole map of a repository; large ones run to tens of MB.
MAX_MODEL_BYTES = 64 * 1024 * 1024
VIEWER_TIMEOUT_SECONDS = 5
CONFIG_KEYS = ("viewer_url", "checkout")
LOOPBACK_HOSTS = frozenset({"localhost", "127.0.0.1"})
# zoom-in-architecture's own rule for a model name (spike/scripts/store.mjs isName):
# letters, digits, "_", "." and "-", and not only dots. So a name is never a path.
NAME = re.compile(r"[\w.-]+", re.ASCII)
TREE_CHILDREN = 12


class ApiError(Exception):
    def __init__(self, status: int, code: str, message: str):
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message


# ── Proxy authentication ────────────────────────────────────────────────────


def verify_proxy_signature(
    header: str, *, method: str, target: str, body: bytes, secret: str, now: float
) -> bool:
    """Check the gateway's ``X-KiroCrew-Proxy`` HMAC; fail closed on anything odd."""
    if not secret or ":" not in header:
        return False
    timestamp, _, signature = header.partition(":")
    if not timestamp.isdigit() or not signature or not signature.isascii():
        return False
    if abs(now - int(timestamp)) > MAX_SKEW_SECONDS:
        return False
    body_hash = hashlib.sha256(body).hexdigest()
    message = f"{timestamp}:{method}:{target}:{body_hash}"
    expected = hmac.new(secret.encode(), message.encode(), hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, signature)


# ── Settings ────────────────────────────────────────────────────────────────


def load_config(data_dir: Path) -> dict:
    config: dict = {key: None for key in CONFIG_KEYS}
    path = data_dir / "config.json"
    if path.is_file():
        stored = json.loads(path.read_text(encoding="utf-8"))
        config.update({key: stored[key] for key in CONFIG_KEYS if key in stored})
    return config


def parse_viewer_url(value: object) -> str | None:
    """A viewer service's base URL: http(s), a host, no path, query, fragment or credentials."""
    if value is None or value == "":
        return None
    if not isinstance(value, str):
        raise ApiError(400, "invalid_config", "viewer_url must be a URL")
    url = value.strip().rstrip("/")
    parts = urlsplit(url)
    if (
        parts.scheme not in ("http", "https")
        or not parts.hostname
        or parts.path
        or parts.query
        or parts.fragment
        or parts.username
        or parts.password
    ):
        raise ApiError(400, "invalid_config", "viewer_url must look like http://localhost:5181")
    try:
        parts.port
    except ValueError as error:
        raise ApiError(400, "invalid_config", f"viewer_url: {error}") from error
    return url


def parse_checkout(value: object) -> str | None:
    """A zoom-in-architecture checkout: an absolute folder holding spike/scripts/zoom.mjs."""
    if value is None or value == "":
        return None
    if not isinstance(value, str):
        raise ApiError(400, "invalid_config", "checkout must be a folder")
    folder = Path(value.strip())
    if not folder.is_absolute():
        raise ApiError(400, "invalid_config", "checkout must be an absolute folder")
    if not (folder / "spike" / "scripts" / "zoom.mjs").is_file():
        raise ApiError(400, "invalid_config", f"{folder} is not a zoom-in-architecture checkout (no spike/scripts/zoom.mjs)")
    return str(folder.resolve())


def save_config(update: object, data_dir: Path) -> dict:
    if not isinstance(update, dict):
        raise ApiError(400, "invalid_config", "config must be a JSON object")
    unknown = set(update) - set(CONFIG_KEYS)
    if unknown:
        raise ApiError(400, "invalid_config", f"unknown config keys: {sorted(unknown)}")
    config = load_config(data_dir)
    if "viewer_url" in update:
        config["viewer_url"] = parse_viewer_url(update["viewer_url"])
    if "checkout" in update:
        config["checkout"] = parse_checkout(update["checkout"])
    data_dir.mkdir(parents=True, exist_ok=True)
    temporary = data_dir / "config.json.tmp"
    temporary.write_text(json.dumps(config, indent=2), encoding="utf-8")
    os.replace(temporary, data_dir / "config.json")
    return config


def describe_config(config: dict) -> dict:
    return {
        **config,
        "can_start_viewer": can_start_viewer(config),
    }


# ── Where maps come from ────────────────────────────────────────────────────


class _NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):  # noqa: ANN002, ANN003
        return None


_opener = build_opener(_NoRedirect())


def _fetch_json(url: str) -> object:
    with _opener.open(Request(url, headers={"Accept": "application/json"}), timeout=VIEWER_TIMEOUT_SECONDS) as response:
        data = response.read(MAX_MODEL_BYTES + 1)
    if len(data) > MAX_MODEL_BYTES:
        raise ValueError("the viewer's answer is too large")
    return json.loads(data)


def viewer_index(url: str) -> list | None:
    """The viewer's list of models, or None when nothing that looks like the viewer answers."""
    try:
        index = _fetch_json(f"{url}/models/index.json")
    except (OSError, URLError, ValueError):
        return None
    return index if isinstance(index, list) else None


def _models_dir(config: dict) -> Path | None:
    checkout = config["checkout"]
    return Path(checkout) / "spike" / "public" / "models" if checkout else None


def _model_file(config: dict, name: str) -> Path | None:
    folder = _models_dir(config)
    if folder is None:
        return None
    path = folder / f"{name}.json"
    # The name rule already keeps it to one plain file name; this restates it for the path.
    return path if path.resolve().parent == folder.resolve() else None


def check_name(name: str) -> str:
    if not NAME.fullmatch(name) or set(name) == {"."}:
        raise ApiError(404, "not_found", "unknown map")
    return name


def _mapped(index: list) -> list[dict]:
    """The imports a viewer index lists (mapped repositories), newest first; samples are left out."""
    maps = [
        {
            "name": entry["name"],
            "title": entry.get("title") or entry["name"],
            "at": entry.get("at"),
            "views": entry.get("views") or [],
        }
        for entry in index
        if isinstance(entry, dict) and entry.get("source") == "import" and isinstance(entry.get("name"), str)
        and NAME.fullmatch(entry["name"])
    ]
    return sorted(maps, key=lambda entry: entry["at"] or "", reverse=True)


def list_maps(config: dict) -> dict:
    url = config["viewer_url"]
    index = viewer_index(url) if url else None
    if index is not None:
        return {"source": "viewer", "viewer_answers": True, "maps": _mapped(index)}
    folder = _models_dir(config)
    if folder is not None:
        path = folder / "index.json"
        stored = json.loads(path.read_text(encoding="utf-8")) if path.is_file() else []
        return {"source": "store", "viewer_answers": False, "maps": _mapped(stored if isinstance(stored, list) else [])}
    return {"source": None, "viewer_answers": False, "maps": []}


def read_model(config: dict, name: str) -> tuple[dict, str]:
    """The viewer's model of map ``name`` and where it came from (``viewer`` or ``store``)."""
    url = config["viewer_url"]
    if url and viewer_index(url) is not None:
        try:
            model = _fetch_json(f"{url}/models/{name}.json")
        except (OSError, URLError, ValueError) as error:
            raise ApiError(404, "not_found", "unknown map") from error
        source = "viewer"
    else:
        path = _model_file(config, name)
        if path is None or not path.is_file():
            raise ApiError(404, "not_found", "unknown map")
        model = json.loads(path.read_text(encoding="utf-8"))
        source = "store"
    if not isinstance(model, dict) or not isinstance(model.get("elements"), list):
        raise ApiError(502, "bad_model", f"map {name} is not a viewer model")
    return model, source


def summarize(model: dict, name: str) -> dict:
    """What the page shows beside the zoomable map: the landscape, its parts, the features and the counts."""
    elements = [e for e in model["elements"] if isinstance(e, dict) and isinstance(e.get("id"), str)]
    relations = model.get("relations") if isinstance(model.get("relations"), list) else []
    children: dict[str | None, list[dict]] = {}
    for element in elements:
        children.setdefault(element.get("parent"), []).append(element)

    def files_under(element_id: str) -> int:
        count = 0
        for child in children.get(element_id, []):
            count += 1 if child.get("kind") == "code" else files_under(child["id"])
        return count

    def card(element: dict) -> dict:
        return {
            "id": element["id"],
            "title": element.get("title") or element["id"],
            "kind": element.get("kind") or "",
            "technology": element.get("technology") or "",
            "description": element.get("description") or "",
            "files": files_under(element["id"]),
        }

    landscape = []
    for top in children.get(None, []):
        parts = [card(child) for child in children.get(top["id"], []) if child.get("kind") != "code"]
        landscape.append({**card(top), "parts": parts[:TREE_CHILDREN], "more_parts": max(0, len(parts) - TREE_CHILDREN)})

    features: dict[str, list[str]] = {}
    for element in elements:
        for feature in element.get("features") or []:
            if isinstance(feature, str):
                features.setdefault(feature, []).append(element.get("title") or element["id"])

    kinds: dict[str, int] = {}
    for element in elements:
        kinds[element.get("kind") or "other"] = kinds.get(element.get("kind") or "other", 0) + 1
    changed = model.get("changed") if isinstance(model.get("changed"), dict) else None
    return {
        "name": name,
        "title": model.get("title") or name,
        "published": model.get("published"),
        "changed_since": changed.get("since") if changed else None,
        "counts": {
            "files": kinds.get("code", 0),
            "parts": sum(n for kind, n in kinds.items() if kind not in ("code", "actor")),
            "links": len(relations),
            "features": len(features),
        },
        "landscape": landscape,
        "features": [{"title": title, "carried_by": carried[:6]} for title, carried in features.items()],
    }


# ── The viewer service, started on demand ───────────────────────────────────


def can_start_viewer(config: dict) -> bool:
    url, checkout = config["viewer_url"], config["checkout"]
    if not url or not checkout:
        return False
    parts = urlsplit(url)
    return parts.scheme == "http" and parts.hostname in LOOPBACK_HOSTS and parts.port is not None


# Runs the viewer the way `npm run dev` does (extract the sample models, which
# also writes models/index.json, then the Vite dev server), as its own children,
# and stops them when its stdin closes. The OS closes it when this backend exits
# by any path, a hard kill included, so a viewer the page started never
# outlives the app's backend.
TETHER = """
const cp = require('child_process')
const [extract, ...vite] = process.argv.slice(1)
let child = null, stopping = false
const end = () => { stopping = true; if (child) child.kill(); process.exit(0) }
process.stdin.on('end', end); process.stdin.on('error', end); process.stdin.resume()
const run = (args, next) => {
  child = cp.spawn(process.execPath, args, { stdio: ['ignore', 'inherit', 'inherit'] })
  child.on('exit', code => { if (!stopping) (code === 0 && next ? next() : process.exit(code ?? 1)) })
}
run([extract], () => run(vite))
"""


class Viewer:
    """The one viewer this backend started, if any; it stops when this backend does."""

    def __init__(self, data_dir: Path):
        self.data_dir = data_dir
        self.process: subprocess.Popen | None = None
        self.lock = threading.Lock()
        atexit.register(self.stop)

    @property
    def log_path(self) -> Path:
        return self.data_dir / "viewer.log"

    def status(self, config: dict) -> dict:
        """Whether the viewer answers, and how the one this page started is doing."""
        url = config["viewer_url"]
        answers = url is not None and viewer_index(url) is not None
        process = self.process
        if process is None:
            started = None
        elif process.poll() is None:
            started = "running" if answers else "starting"
        else:
            started = "exited"
        log = self.log_path.read_text(encoding="utf-8", errors="replace")[-2000:] if started else ""
        return {"viewer_answers": answers, "started": started, "log": log}

    def start(self, config: dict) -> dict:
        """Starts the viewer in the background; the page follows it through ``status``."""
        url = config["viewer_url"]
        if not url:
            raise ApiError(409, "not_configured", "set the viewer URL first")
        if viewer_index(url) is not None:
            return self.status(config)
        if not can_start_viewer(config):
            raise ApiError(409, "cannot_start", "the page starts a viewer only at http://localhost:<port> or http://127.0.0.1:<port>, with the checkout set")
        spike = Path(config["checkout"]) / "spike"
        vite = spike / "node_modules" / "vite" / "bin" / "vite.js"
        if not vite.is_file():
            raise ApiError(409, "not_installed", f"run npm install in {spike} first")
        node = shutil.which("node")
        if node is None:
            raise ApiError(409, "no_node", "node is not on the PATH the gateway runs with")
        parts = urlsplit(url)
        with self.lock:
            if self.process is not None and self.process.poll() is None:
                return self.status(config)
            self.data_dir.mkdir(parents=True, exist_ok=True)
            with self.log_path.open("wb") as log:
                self.process = subprocess.Popen(
                    [node, "-e", TETHER, str(spike / "scripts" / "extract-likec4.mjs"),
                     str(vite), "--port", str(parts.port), "--strictPort", "--host", parts.hostname],
                    cwd=spike,
                    stdin=subprocess.PIPE,
                    stdout=log,
                    stderr=subprocess.STDOUT,
                )
        return self.status(config)

    def stop(self) -> None:
        process = self.process
        if process is not None and process.poll() is None:
            process.stdin.close()
            try:
                process.wait(timeout=10)
            except subprocess.TimeoutExpired:
                process.kill()


# ── Routes ──────────────────────────────────────────────────────────────────


def _json_body(headers, body: bytes) -> object:
    # Same rule as the viewer's /upload: a write says it is JSON.
    kind = str(headers.get("Content-Type") or "").split(";")[0].strip().lower()
    if kind != "application/json":
        raise ApiError(415, "unsupported_media_type", "send content-type application/json")
    try:
        return json.loads(body or b"null")
    except json.JSONDecodeError as error:
        raise ApiError(400, "invalid_json", str(error)) from error


def route(method: str, path: str, headers, body: bytes, app: "App") -> object:
    segments = [unquote(part) for part in path.strip("/").split("/")]
    if segments[:1] != ["api"]:
        raise ApiError(404, "not_found", path)
    segments = segments[1:]
    config = load_config(app.data_dir)

    if segments == ["config"]:
        if method == "GET":
            return describe_config(config)
        if method == "PUT":
            return describe_config(save_config(_json_body(headers, body), app.data_dir))
    elif segments == ["maps"]:
        if method == "GET":
            return list_maps(config)
    elif len(segments) == 2 and segments[0] == "maps":
        if method == "GET":
            name = check_name(segments[1])
            model, source = read_model(config, name)
            return {**summarize(model, name), "source": source}
    elif segments == ["viewer"]:
        if method == "GET":
            return app.viewer.status(config)
    elif segments == ["viewer", "start"]:
        if method == "POST":
            return app.viewer.start(config)
    else:
        raise ApiError(404, "not_found", path)
    raise ApiError(405, "method_not_allowed", method)


class App:
    def __init__(self, data_dir: Path):
        self.data_dir = data_dir
        self.viewer = Viewer(data_dir)


class Handler(BaseHTTPRequestHandler):
    app: App
    app_name = os.environ.get("KIROCREW_APP_NAME", "zoom-architecture")

    def do_GET(self) -> None:
        self._dispatch("GET")

    def do_PUT(self) -> None:
        self._dispatch("PUT")

    def do_POST(self) -> None:
        self._dispatch("POST")

    def _dispatch(self, method: str) -> None:
        target = urlsplit(self.path)
        if method == "GET" and target.path == "/health":
            self._send(200, {"status": "ok", "app": self.app_name})
            return
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            length = -1
        if length < 0 or length > MAX_BODY_BYTES:
            self._send(413, {"code": "body_too_large", "error": "request body too large"})
            return
        body = self.rfile.read(length) if length else b""
        if not verify_proxy_signature(
            self.headers.get("X-KiroCrew-Proxy", ""),
            method=method,
            target=self.path,
            body=body,
            secret=os.environ.get("KIROCREW_PROXY_SECRET", ""),
            now=time.time(),
        ):
            self._send(401, {"code": "unauthenticated", "error": "invalid proxy signature"})
            return
        try:
            payload = route(method, target.path, self.headers, body, self.app)
        except ApiError as error:
            self._send(error.status, {"code": error.code, "error": error.message})
            return
        except (OSError, ValueError) as error:
            self._send(500, {"code": "internal_error", "error": str(error)})
            return
        self._send(200, payload)

    def _send(self, status: int, payload: object) -> None:
        encoded = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(encoded)))
        self.end_headers()
        self.wfile.write(encoded)

    def log_message(self, *args) -> None:  # noqa: ANN002
        pass


class Server(ThreadingHTTPServer):
    # On Windows SO_REUSEADDR lets a second copy bind a live port; Kiro Crew
    # detects port collisions by the child failing its bind, so let it fail.
    allow_reuse_address = not sys.platform.startswith("win")
    daemon_threads = True


def main() -> None:
    port = int(os.environ["PORT"])
    Handler.app = App(DATA_DIR)
    print(f"zoom-architecture backend on 127.0.0.1:{port}", flush=True)
    try:
        Server(("127.0.0.1", port), Handler).serve_forever()
    finally:
        Handler.app.viewer.stop()


if __name__ == "__main__":
    main()
