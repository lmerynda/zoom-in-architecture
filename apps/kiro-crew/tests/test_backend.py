"""The Kiro Crew app's backend, driven the way the gateway drives it.

Each test class starts the real ``backend/server.py`` as its own process, from
a copy laid out like an installed app (``<app>/backend/server.py`` with
``<app>/data/`` beside it), with ``PORT`` and ``KIROCREW_PROXY_SECRET`` in its
environment, and sends it requests signed as the gateway's proxy signs them.

``LiveViewerTest`` starts the real zoom-in-architecture viewer from this
checkout through the backend, so it needs ``npm install`` in ``spike/`` like
the viewer's own tests. Run with ``python -m unittest discover apps/kiro-crew/tests``.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

APP = Path(__file__).resolve().parent.parent
CHECKOUT = APP.parent.parent
SECRET = "test-proxy-secret"


def free_port() -> int:
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        return probe.getsockname()[1]


def answers(port: int) -> bool:
    try:
        with socket.create_connection(("127.0.0.1", port), timeout=0.5):
            return True
    except OSError:
        return False


def signature(method: str, target: str, body: bytes, *, secret: str = SECRET, at: int | None = None) -> str:
    timestamp = str(int(time.time()) if at is None else at)
    message = f"{timestamp}:{method}:{target}:{hashlib.sha256(body).hexdigest()}"
    return f"{timestamp}:{hmac.new(secret.encode(), message.encode(), hashlib.sha256).hexdigest()}"


class Backend:
    """The real backend process, installed into a temporary app folder."""

    def __init__(self, root: Path):
        self.app = root / "app"
        (self.app / "backend").mkdir(parents=True)
        shutil.copy(APP / "backend" / "server.py", self.app / "backend" / "server.py")
        self.port = free_port()
        environment = {**os.environ, "PORT": str(self.port), "KIROCREW_PROXY_SECRET": SECRET,
                       "KIROCREW_APP_NAME": "zoom-architecture"}
        self.process = subprocess.Popen([sys.executable, str(self.app / "backend" / "server.py")], env=environment,
                                        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        deadline = time.monotonic() + 20
        while not answers(self.port):
            if self.process.poll() is not None or time.monotonic() > deadline:
                raise RuntimeError("the backend did not start")
            time.sleep(0.05)

    def request(self, method: str, target: str, payload: object = None, *, sign: bool = True,
                headers: dict | None = None, body: bytes | None = None) -> tuple[int, object]:
        data = body if body is not None else (b"" if payload is None else json.dumps(payload).encode())
        sent = {"Content-Type": "application/json", **(headers or {})}
        if sign:
            sent["X-KiroCrew-Proxy"] = signature(method, target, data)
        request = Request(f"http://127.0.0.1:{self.port}{target}", data=data if method != "GET" else None,
                          method=method, headers=sent)
        try:
            with urlopen(request, timeout=30) as response:
                return response.status, json.loads(response.read())
        except HTTPError as error:
            return error.code, json.loads(error.read() or b"null")

    def stop(self) -> None:
        self.process.terminate()
        self.process.wait(timeout=10)


def model(title: str) -> dict:
    """A small viewer model: two apps with parts and files, a database, an actor, two features."""
    def element(id_: str, kind: str, title_: str, *, features: list[str] | None = None, path: str | None = None) -> dict:
        parent = id_.rsplit(".", 1)[0] if "." in id_ else None
        return {"id": id_, "parent": parent, "title": title_, "kind": kind, "description": f"{title_} does its part.",
                "technology": "React" if id_ == "web" else "", "tags": [], "features": features or [],
                "metadata": {"path": path} if path else {}}
    return {
        "name": "shop",
        "title": title,
        "elements": [
            element("customer", "actor", "Customer"),
            element("web", "webapp", "Storefront"),
            element("web.checkout", "component", "Checkout", features=["Checkout"]),
            element("web.checkout.cart", "code", "cart.ts", features=["Checkout"], path="web/src/checkout/cart.ts"),
            element("web.checkout.pay", "code", "pay.ts", path="web/src/checkout/pay.ts"),
            element("api", "app", "Orders API"),
            element("api.orders", "component", "Orders", features=["Checkout", "Order history"]),
            element("api.orders.controller", "code", "OrderController.java", path="api/OrderController.java"),
            element("db", "database", "PostgreSQL"),
        ],
        "relations": [
            {"source": "web.checkout.pay", "target": "api.orders.controller", "title": "POST /orders", "kind": "link"},
            {"source": "api.orders.controller", "target": "db", "title": "orders", "kind": "link"},
        ],
        "published": {"commit": "0123456789abcdef", "dirty": False, "at": "2026-12-01T10:00:00.000Z"},
    }


INDEX = [
    {"name": "old-shop", "title": "Old Shop", "source": "import", "at": "2026-01-01T00:00:00.000Z"},
    {"name": "shop", "title": "Shop", "source": "import", "at": "2026-12-01T10:00:00.000Z", "views": ["requests"]},
    {"name": "acme", "title": "acme", "source": "sample"},
]


def make_checkout(root: Path) -> Path:
    """A zoom-in-architecture checkout's store as the viewer leaves it: models/index.json and models/<name>.json."""
    checkout = root / "zoom"
    (checkout / "spike" / "scripts").mkdir(parents=True)
    (checkout / "spike" / "scripts" / "zoom.mjs").write_text("// stand-in\n", encoding="utf-8")
    models = checkout / "spike" / "public" / "models"
    models.mkdir(parents=True)
    (models / "index.json").write_text(json.dumps(INDEX), encoding="utf-8")
    (models / "shop.json").write_text(json.dumps(model("Shop (stored)")), encoding="utf-8")
    # Files the API must never serve: one beside the models folder, one in the checkout root.
    (checkout / "spike" / "public" / "secret.json").write_text(json.dumps(model("SECRET")), encoding="utf-8")
    (checkout / "secret.json").write_text(json.dumps(model("SECRET")), encoding="utf-8")
    return checkout


class StandInViewer:
    """Serves /models/* the way the viewer does, with its own titles so a test can tell where a map came from."""

    def __init__(self):
        files = {"/models/index.json": INDEX, "/models/shop.json": model("Shop (viewer)")}

        class Handler(BaseHTTPRequestHandler):
            def do_GET(self) -> None:  # noqa: N802
                found = files.get(self.path.split("?")[0])
                # Like Vite, an unknown path gets the page, not a 404.
                body = json.dumps(found).encode() if found is not None else b"<!doctype html><title>viewer</title>"
                self.send_response(200)
                self.send_header("Content-Type", "application/json" if found is not None else "text/html")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

            def log_message(self, *args) -> None:  # noqa: ANN002
                pass

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.url = f"http://127.0.0.1:{self.server.server_address[1]}"
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def close(self) -> None:
        self.server.shutdown()
        self.server.server_close()


class BackendTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.root = Path(tempfile.mkdtemp(prefix="zoom-crew-"))
        cls.checkout = make_checkout(cls.root)
        cls.backend = Backend(cls.root)
        cls.viewer = StandInViewer()
        cls.closed_url = f"http://127.0.0.1:{free_port()}"

    @classmethod
    def tearDownClass(cls) -> None:
        cls.backend.stop()
        cls.viewer.close()
        shutil.rmtree(cls.root, ignore_errors=True)

    def configure(self, **settings: object) -> dict:
        status, body = self.backend.request("PUT", "/api/config", settings)
        self.assertEqual(status, 200, body)
        return body

    # ── the gateway's signature ──

    def test_health_needs_no_signature(self) -> None:
        status, body = self.backend.request("GET", "/health", sign=False)
        self.assertEqual((status, body), (200, {"status": "ok", "app": "zoom-architecture"}))

    def test_every_api_route_refuses_an_unsigned_request(self) -> None:
        for method, target in (("GET", "/api/config"), ("PUT", "/api/config"), ("GET", "/api/maps"),
                               ("GET", "/api/maps/shop"), ("GET", "/api/viewer"), ("POST", "/api/viewer/start"),
                               ("GET", "/api/nothing-here")):
            with self.subTest(method=method, target=target):
                status, body = self.backend.request(method, target, sign=False)
                self.assertEqual((status, body["code"]), (401, "unauthenticated"))

    def test_a_signature_that_does_not_fit_the_request_is_refused(self) -> None:
        body = json.dumps({"viewer_url": "http://localhost:1"}).encode()
        wrong = {
            "another secret": signature("PUT", "/api/config", body, secret="other"),
            "another target": signature("PUT", "/api/maps", body),
            "another method": signature("POST", "/api/config", body),
            "another body": signature("PUT", "/api/config", b"{}"),
            "stale": signature("PUT", "/api/config", body, at=int(time.time()) - 120),
            "from the future": signature("PUT", "/api/config", body, at=int(time.time()) + 120),
            "no timestamp": "abc:def",
            "empty": "",
            "non-ASCII": f"{int(time.time())}:é",
        }
        for case, header in wrong.items():
            with self.subTest(case=case):
                status, answer = self.backend.request("PUT", "/api/config", sign=False, body=body,
                                                      headers={"X-KiroCrew-Proxy": header})
                self.assertEqual((status, answer["code"]), (401, "unauthenticated"))

    def test_an_oversized_body_is_refused_before_anything_else(self) -> None:
        status, body = self.backend.request("PUT", "/api/config", body=b" " * (16 * 1024 + 1))
        self.assertEqual((status, body["code"]), (413, "body_too_large"))

    # ── settings ──

    def test_settings_must_be_json_and_known(self) -> None:
        status, body = self.backend.request("PUT", "/api/config", {"viewer_url": None},
                                            headers={"Content-Type": "text/plain"})
        self.assertEqual((status, body["code"]), (415, "unsupported_media_type"))
        for update in ({"port": 5180}, [], "x", {"viewer_url": 5180}):
            with self.subTest(update=update):
                status, body = self.backend.request("PUT", "/api/config", update)
                self.assertEqual((status, body["code"]), (400, "invalid_config"))

    def test_a_viewer_url_is_an_http_origin(self) -> None:
        for url in ("localhost:5181", "ftp://localhost:5181", "http://localhost:5181/maps", "http://u:p@localhost:1",
                    "http://localhost:5181?x=1", "http://localhost:99999", "http://"):
            with self.subTest(url=url):
                status, body = self.backend.request("PUT", "/api/config", {"viewer_url": url})
                self.assertEqual((status, body["code"]), (400, "invalid_config"))
        self.assertEqual(self.configure(viewer_url="http://localhost:5181/")["viewer_url"], "http://localhost:5181")

    def test_a_checkout_is_an_absolute_zoom_in_architecture_folder(self) -> None:
        for folder in ("zoom", str(self.root), str(self.root / "missing")):
            with self.subTest(folder=folder):
                status, body = self.backend.request("PUT", "/api/config", {"checkout": folder})
                self.assertEqual((status, body["code"]), (400, "invalid_config"))

    def test_settings_persist_in_the_apps_data_folder(self) -> None:
        body = self.configure(viewer_url="http://127.0.0.1:5181", checkout=str(self.checkout))
        self.assertEqual(body, {"viewer_url": "http://127.0.0.1:5181", "checkout": str(self.checkout.resolve()),
                                "can_start_viewer": True})
        stored = json.loads((self.backend.app / "data" / "config.json").read_text(encoding="utf-8"))
        self.assertEqual(stored, {"viewer_url": "http://127.0.0.1:5181", "checkout": str(self.checkout.resolve())})
        status, again = self.backend.request("GET", "/api/config")
        self.assertEqual((status, again), (200, body))
        # Clearing one leaves the other.
        self.assertEqual(self.configure(viewer_url="")["checkout"], str(self.checkout.resolve()))

    # ── maps ──

    def test_with_nothing_set_there_are_no_maps(self) -> None:
        self.configure(viewer_url=None, checkout=None)
        status, body = self.backend.request("GET", "/api/maps")
        self.assertEqual((status, body), (200, {"source": None, "viewer_answers": False, "maps": []}))
        status, body = self.backend.request("GET", "/api/maps/shop")
        self.assertEqual((status, body["code"]), (404, "not_found"))

    def test_maps_come_from_the_store_when_no_viewer_answers(self) -> None:
        self.configure(viewer_url=self.closed_url, checkout=str(self.checkout))
        status, body = self.backend.request("GET", "/api/maps")
        self.assertEqual(status, 200)
        self.assertEqual((body["source"], body["viewer_answers"]), ("store", False))
        # Mapped repositories only, newest first; the samples are the viewer's own.
        self.assertEqual([m["name"] for m in body["maps"]], ["shop", "old-shop"])
        self.assertEqual(body["maps"][0], {"name": "shop", "title": "Shop", "at": "2026-12-01T10:00:00.000Z",
                                           "views": ["requests"]})
        status, detail = self.backend.request("GET", "/api/maps/shop")
        self.assertEqual((status, detail["source"], detail["title"]), (200, "store", "Shop (stored)"))

    def test_maps_come_from_the_viewer_when_it_answers(self) -> None:
        self.configure(viewer_url=self.viewer.url, checkout=str(self.checkout))
        status, body = self.backend.request("GET", "/api/maps")
        self.assertEqual((status, body["source"], body["viewer_answers"]), (200, "viewer", True))
        self.assertEqual([m["name"] for m in body["maps"]], ["shop", "old-shop"])
        status, detail = self.backend.request("GET", "/api/maps/shop")
        self.assertEqual((status, detail["source"], detail["title"]), (200, "viewer", "Shop (viewer)"))
        # A name the viewer does not hold comes back as its page, which is not a map.
        status, missing = self.backend.request("GET", "/api/maps/old-shop")
        self.assertEqual((status, missing["code"]), (404, "not_found"))

    def test_a_map_summary_is_the_landscape_features_and_counts(self) -> None:
        self.configure(viewer_url=None, checkout=str(self.checkout))
        status, detail = self.backend.request("GET", "/api/maps/shop")
        self.assertEqual(status, 200)
        self.assertEqual(detail["counts"], {"files": 3, "parts": 5, "links": 2, "features": 2})
        self.assertEqual(detail["published"]["commit"], "0123456789abcdef")
        self.assertEqual([(c["id"], c["files"]) for c in detail["landscape"]],
                         [("customer", 0), ("web", 2), ("api", 1), ("db", 0)])
        storefront = detail["landscape"][1]
        self.assertEqual((storefront["kind"], storefront["technology"]), ("webapp", "React"))
        self.assertEqual([(p["id"], p["files"]) for p in storefront["parts"]], [("web.checkout", 2)])
        self.assertEqual(detail["features"], [
            {"title": "Checkout", "carried_by": ["Checkout", "cart.ts", "Orders"]},
            {"title": "Order history", "carried_by": ["Orders"]},
        ])

    def test_a_map_name_never_reaches_outside_the_models_folder(self) -> None:
        self.configure(viewer_url=None, checkout=str(self.checkout))
        for name in ("..", "...", "%2e%2e", "..%2Fsecret", "..%5Csecret", "..%5C..%5Csecret", "%2E%2E%2F%2E%2E%2Fsecret",
                     "C%3A%5Csecret", "%2Fsecret", "secret%00", "sh%C3%B3p", "shop%20"):
            with self.subTest(name=name):
                status, body = self.backend.request("GET", f"/api/maps/{name}")
                self.assertIn(status, (404,), body)
                self.assertNotIn("SECRET", json.dumps(body))
        status, body = self.backend.request("GET", "/api/maps/shop/../secret")
        self.assertEqual(status, 404)

    def test_reads_only_take_get(self) -> None:
        for method, target in (("POST", "/api/maps"), ("PUT", "/api/maps/shop"), ("POST", "/api/config"),
                               ("POST", "/api/viewer"), ("GET", "/api/viewer/start")):
            with self.subTest(method=method, target=target):
                status, body = self.backend.request(method, target)
                self.assertEqual((status, body["code"]), (405, "method_not_allowed"))

    # ── starting the viewer ──

    def test_the_page_starts_a_viewer_only_on_this_machine_from_an_installed_checkout(self) -> None:
        self.configure(viewer_url=None, checkout=str(self.checkout))
        status, body = self.backend.request("POST", "/api/viewer/start")
        self.assertEqual((status, body["code"]), (409, "not_configured"))
        for url in ("http://example.com:5181", "https://localhost:5181", "http://localhost", "http://192.168.1.2:5181"):
            with self.subTest(url=url):
                self.configure(viewer_url=url)
                status, body = self.backend.request("POST", "/api/viewer/start")
                self.assertEqual((status, body["code"]), (409, "cannot_start"))
        self.configure(viewer_url=self.closed_url)
        status, body = self.backend.request("POST", "/api/viewer/start")
        self.assertEqual((status, body["code"]), (409, "not_installed"))
        status, body = self.backend.request("GET", "/api/viewer")
        self.assertEqual((status, body), (200, {"viewer_answers": False, "started": None, "log": ""}))

    def test_a_viewer_that_already_answers_is_not_started_again(self) -> None:
        self.configure(viewer_url=self.viewer.url, checkout=str(self.checkout))
        status, body = self.backend.request("POST", "/api/viewer/start")
        self.assertEqual((status, body), (200, {"viewer_answers": True, "started": None, "log": ""}))


class LiveViewerTest(unittest.TestCase):
    """Starts this checkout's real viewer through the backend, and proves it stops with the backend."""

    def test_the_viewer_starts_on_demand_and_stops_with_the_backend(self) -> None:
        root = Path(tempfile.mkdtemp(prefix="zoom-crew-live-"))
        backend = Backend(root)
        port = free_port()
        try:
            status, body = backend.request("PUT", "/api/config",
                                           {"viewer_url": f"http://127.0.0.1:{port}", "checkout": str(CHECKOUT)})
            self.assertEqual((status, body["can_start_viewer"]), (200, True), body)
            status, body = backend.request("POST", "/api/viewer/start")
            # A warm checkout can be up before the answer is written.
            self.assertEqual(status, 200, body)
            self.assertIn(body["started"], ("starting", "running"), body)
            deadline = time.monotonic() + 180
            while not body["viewer_answers"]:
                self.assertLess(time.monotonic(), deadline, body["log"])
                self.assertNotEqual(body["started"], "exited", body["log"])
                time.sleep(1)
                status, body = backend.request("GET", "/api/viewer")
            self.assertEqual(body["started"], "running")
            status, maps = backend.request("GET", "/api/maps")
            self.assertEqual((status, maps["source"], maps["viewer_answers"]), (200, "viewer", True))
            # Starting again while it runs changes nothing.
            status, again = backend.request("POST", "/api/viewer/start")
            self.assertEqual((status, again["started"]), (200, "running"))
        finally:
            # A hard stop, as a crash or the gateway would: the viewer must not outlive it.
            backend.process.kill()
            backend.process.wait(timeout=10)
        deadline = time.monotonic() + 30
        while answers(port):
            self.assertLess(time.monotonic(), deadline, "the viewer outlived the backend")
            time.sleep(0.5)
        shutil.rmtree(root, ignore_errors=True)


if __name__ == "__main__":
    unittest.main()
