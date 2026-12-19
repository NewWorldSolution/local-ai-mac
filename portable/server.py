"""Local AI Desk, Windows and Linux. Python 3.10+, standard library only."""
import contextlib
import ctypes
import hmac
import http.client
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import re
import secrets
import socket
import sqlite3
import sys
import threading
import time
import webbrowser

HERE = Path(__file__).resolve().parent
UI = HERE.parent / "src"
WINDOWS = sys.platform == "win32"
HOME = (Path(os.environ.get("LOCALAPPDATA") or Path.home() / "AppData/Local") if WINDOWS
        else Path(os.environ.get("XDG_DATA_HOME") or Path.home() / ".local/share"))
STORE = HOME / "LocalAIDesk"
MIB = 1024 ** 2
LIMIT = 16 * MIB
CHAT_ID = re.compile(r"[0-9a-f]{32}")
TAG = re.compile(r"[a-zA-Z0-9][a-zA-Z0-9_+./-]*:[a-zA-Z0-9][a-zA-Z0-9_.+-]*")
ASSETS = {"/" + name: UI / name for name in (
    "desk.js", "agents.js", "sources.js", "workspace.js", "formatting.js", "help.js",
    "mark.svg", "style.css", "agents.css", "workspace.css", "help.css")}
ASSETS["/bridge.js"] = HERE / "bridge.js"
ASSETS["/browser.css"] = HERE / "browser.css"
ASSETS["/"] = UI / "index.html"
TYPES = {".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml"}
TOKEN = secrets.token_urlsafe(32)
LAUNCH_LOCK = threading.Lock()
LAUNCH_CODE = None
LAUNCH_UNTIL = 0.0


def issue_code():
    global LAUNCH_CODE, LAUNCH_UNTIL
    with LAUNCH_LOCK:
        LAUNCH_CODE = secrets.token_hex(10)
        LAUNCH_UNTIL = time.monotonic() + 180
        return LAUNCH_CODE


def exchange(code):
    global LAUNCH_CODE
    with LAUNCH_LOCK:
        if (LAUNCH_CODE and time.monotonic() < LAUNCH_UNTIL
                and hmac.compare_digest(code.encode(), LAUNCH_CODE.encode())):
            LAUNCH_CODE = None
            return TOKEN
    return None


JOB_LOCK = threading.Lock()
CANCEL = threading.Event()
JOB_STATE = threading.Lock()
ACTIVE = None
EARLY_STOPS = {}


class Problem(Exception):
    """Only these messages are displayed to the user."""


def encode(obj):
    return json.dumps(obj, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode()


def memory():
    """Return physical memory, currently available RAM and swap/commit use in bytes."""
    if WINDOWS:
        class Memory(ctypes.Structure):
            _fields_ = [("length", ctypes.c_uint32), ("load", ctypes.c_uint32)] + [
                (key, ctypes.c_uint64) for key in ("total", "free", "commit", "remaining",
                                                  "virtual", "virtual_free", "extended")]
        report = Memory()
        report.length = ctypes.sizeof(report)
        if not ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(report)):
            raise OSError("Memory information unavailable")
        # Commit includes physical memory. Use the RAM floor on Windows.
        return report.total, report.free, 0
    data = {}
    for line in Path("/proc/meminfo").read_text().splitlines():
        key, value = line.split(":", 1)
        data[key] = int(value.split()[0]) * 1024
    return data["MemTotal"], data["MemAvailable"], data["SwapTotal"] - data["SwapFree"]


def local_api(path, body=None):
    """Fixed loopback destination. No proxies, forwarding, redirects or model pulls."""
    connection = http.client.HTTPConnection("127.0.0.1", 11434, timeout=5)
    try:
        connection.request("POST" if body else "GET", "/api/" + path,
                           encode(body) if body else None, {"Content-Type": "application/json"})
        response = connection.getresponse()
        if response.status != 200:
            raise Problem("Ollama could not read local model information. Check that it is running.")
        obj = json.loads(response.read(4 * MIB))
        if not isinstance(obj, dict):
            raise ValueError()
        return obj
    finally:
        connection.close()


def remote(obj):
    return any(obj.get(k) for k in ("remote_host", "remote_model", "remoteHost", "remoteModel"))


def check_version():
    version = local_api("version").get("version")
    if not isinstance(version, str) or not re.fullmatch(r"\d+\.\d+\.\d+(?:[-+][\w.+-]+)?", version):
        raise Problem("Cannot confirm the local Ollama version. Check the service and refresh.")
    return version


def chat_candidate(row):
    caps = row.get("capabilities")
    if caps:
        return "completion" in caps
    family = (row.get("details") or {}).get("family", "")
    return not re.search(r"embed|(?:^|[/_.:-])(?:bge|bert|nomic-bert|e5|minilm|gte|rerank)(?:[/_.:-]|$)",
                         row.get("name", "") + ":" + family, re.I)


def status():
    state = dict(kind="status", models={}, room=0, total=0, magnitude=False, conflict="",
                 modelDirectory="Local Ollama · 127.0.0.1:11434", ollamaReady=False, setup="")
    try:
        total, room, _ = memory()
        state.update(total=round(total / 2**30, 1), room=round(room / 2**30, 1))
    except (OSError, KeyError, ValueError):
        state["setup"] = "Could not read available memory on this computer."
        return state
    try:
        state["ollamaVersion"] = check_version()
        rows = local_api("tags")["models"]
        state["ollamaReady"] = True
        for row in rows:
            name = row.get("name", "")
            size = row.get("size", 0)
            if (not chat_candidate(row) or not TAG.fullmatch(name) or len(name) > 250 or remote(row) or
                    "cloud" in name.lower().split(":")[-1] or type(size) is not int or size <= 0):
                continue
            need = size / 2**30 + 3
            state["models"]["model:" + name] = dict(
                name=name, engine="Ollama", installed=True, need=round(need, 2),
                fits=room >= need * 2**30, extendedNeed=round(need + 1, 2),
                extendedFits=room >= (need + 1) * 2**30)
        if not state["models"]:
            state["setup"] = "No local models found. Install a chat model in Ollama, then click Refresh."
        if local_api("ps").get("models"):
            state["conflict"] = "Ollama has a model loaded. Wait for it to unload or stop it in Ollama, then refresh."
    except Problem as exc:
        state["setup"] = str(exc)
    except (OSError, ValueError, TypeError, KeyError, AttributeError, http.client.HTTPException):
        state["setup"] = "Start Ollama locally on port 11434, then click Refresh. Help works offline."
    return state


def check_request(body):
    choices, history = body.get("choices"), body.get("history")
    ctx, output = body.get("context"), body.get("output")
    if (type(ctx) is not int or ctx not in (8192, 16384) or type(output) is not int
            or output not in (2048, 4096, 6144, 8192) or output >= ctx):
        raise Problem("Check context and reply limits.")
    if not isinstance(choices, list) or len(choices) not in (1, 2):
        raise Problem("Choose one or two local models.")
    if (not isinstance(history, list) or len(history) % 2 != 1
            or len(choices) == 2 and len(history) != 1):
        raise Problem("Start a new chat and try again.")
    messages = []
    for n, item in enumerate(history):
        role = "assistant" if n % 2 else "user"
        if item.get("role") != role or not isinstance(item.get("content"), str):
            raise Problem("Invalid message.")
        messages.append({"role": role, "content": item["content"]})
    if sum(len(m["content"]) for m in messages) > 40000 * (ctx // 8192):
        raise Problem("Shorten the prompt or use Compact.")
    return choices, messages, ctx, output


def infer(choice, messages, ctx, output, send, first):
    send("phase", text="Checking local model")
    current = status()
    # The preceding request asked for immediate unload. Allow the local
    # service a short interval to finish before starting the second side.
    if not first:
        send("phase", text="Waiting for memory after the first model")
        for _ in range(60):
            info = current["models"].get(choice.get("id"))
            if current["setup"] or not info:
                break
            if not current["conflict"] and info["extendedFits" if ctx == 16384 else "fits"]:
                break
            if CANCEL.wait(0.5):
                return
            current = status()
    if CANCEL.is_set():
        return
    if current["setup"] or current["conflict"]:
        raise Problem(current["setup"] or current["conflict"])
    model = current["models"].get(choice.get("id"))
    mode = choice.get("mode")
    if not model or choice.get("engine", "default") != "default" or mode not in ("auto", "on", "off"):
        raise Problem("Select an installed Ollama chat model.")
    if not model["extendedFits" if ctx == 16384 else "fits"]:
        raise Problem("Insufficient free RAM. Choose a smaller model or lower context.")
    name = model["name"]
    check_version()
    info = local_api("show", {"model": name})
    if remote(info) or not info.get("model_info"):
        raise Problem("Local weights could not be confirmed. Choose another installed model.")
    if info.get("capabilities") and "completion" not in info["capabilities"]:
        raise Problem("This model does not support chat.")
    payload = dict(model=name, messages=messages, stream=True, keep_alive=0, truncate=False,
                   options=dict(num_ctx=ctx, num_predict=output))
    if mode != "auto":
        payload["think"] = mode == "on"
    check_version()
    _, _, initial_swap = memory()
    conn = http.client.HTTPConnection("127.0.0.1", 11434, timeout=420)
    finished = threading.Event()
    pressure = threading.Event()

    def watch():
        while not finished.wait(0.4):
            try:
                _, free, swap = memory()
                if free < 768 * MIB or swap - initial_swap > 768 * MIB:
                    pressure.set()
            except (OSError, KeyError, ValueError):
                pressure.set()
            if pressure.is_set() or CANCEL.is_set():
                if stream_socket is not None:
                    with contextlib.suppress(OSError, AttributeError):
                        stream_socket.shutdown(socket.SHUT_RDWR)
                    return

    started = time.monotonic()
    send("phase", text="Loading model")
    monitor = threading.Thread(target=watch, daemon=True)
    visible = thinking = False
    try:
        conn.connect()
        stream_socket = conn.sock
        monitor.start()
        if CANCEL.is_set():
            return
        conn.request("POST", "/api/chat", encode(payload), {"Content-Type": "application/json"})
        response = conn.getresponse()
        if response.status != 200:
            raise Problem("Ollama declined the request. Try Model default, a shorter prompt or another model.")
        for raw in response:
            if CANCEL.is_set() or pressure.is_set():
                break
            if not raw.strip():
                continue
            event = json.loads(raw)
            if event.get("error"):
                raise Problem("Ollama could not finish this reply.")
            message = event.get("message", {})
            if message.get("thinking") and not thinking and not visible:
                send("phase", text="Thinking")
                thinking = True
            if message.get("content"):
                if not visible:
                    send("phase", text="Answering")
                visible = True
                send("text", text=message["content"])
            if event.get("done"):
                send("usage", prompt=event.get("prompt_eval_count"), generated=event.get("eval_count"))
                warning = ""
                if event.get("done_reason") == "length":
                    warning = "Reply stopped at the token limit. Try Continue or a larger reply limit."
                elif not visible:
                    warning = "No visible answer arrived. Try a shorter prompt or change the thinking setting."
                send("result", seconds=round(time.monotonic() - started, 2), warning=warning)
                return
        if not CANCEL.is_set():
            raise Problem("The local connection closed before the reply finished.")
    finally:
        finished.set()
        conn.close()
        if pressure.is_set():
            raise Problem("Stopped because memory is low. Choose a smaller model.")


def run(body, emit):
    global ACTIVE
    job = body.get("job")
    if not isinstance(job, str) or not job or len(job) > 64:
        emit(dict(kind="error", text="Unable to identify this request. Reload the page."))
        emit(dict(kind="done", cancelled=False))
        return
    if not JOB_LOCK.acquire(blocking=False):
        emit(dict(kind="error", text="Another local reply is running."))
        emit(dict(kind="done", cancelled=False))
        return
    with JOB_STATE:
        ACTIVE = job
        CANCEL.clear()
        if EARLY_STOPS.pop(job, 0) > time.monotonic():
            CANCEL.set()
    try:
        choices, messages, ctx, output = check_request(body)
        for index, choice in enumerate(choices):
            if CANCEL.is_set():
                break

            def send(kind, **fields):
                emit(dict(kind=kind, index=index, **fields))
            try:
                infer(choice, messages, ctx, output, send, index == 0)
            except Problem as exc:
                if not CANCEL.is_set():
                    send("error", text=str(exc))
                break
            except (OSError, ValueError, http.client.HTTPException):
                if not CANCEL.is_set():
                    send("error", text="The connection to the local Ollama service was interrupted.")
                break
    except Problem as exc:
        emit(dict(kind="error", text=str(exc)))
    except (ValueError, KeyError, TypeError, AttributeError):
        emit(dict(kind="error", text="Could not read the local request or response."))
    finally:
        with JOB_STATE:
            cancelled = CANCEL.is_set()
            ACTIVE = None
            JOB_LOCK.release()
        emit(dict(kind="done", cancelled=cancelled))


def summary(row):
    return {**{k: row.get(k) for k in ("id", "name", "project", "pinned", "archived", "updated")},
            "pair": len(row["picks"]) == 2}


def search_chat(record, query):
    def fields():
        for i, t in enumerate(record["turns"]):
            yield i, t["prompt"]
            for x in t["outputs"]:
                yield i, x.get("text", "")
            for ref in t.get("references", []):
                yield i, ref["name"]
        yield -1, (record.get("compact") or {}).get("text", "")
        yield -1, record["name"]

    for i, value in fields():
        offset = value.casefold().find(query)
        if offset >= 0:
            return dict(id=record["id"], turn=i, snippet=value[max(0, offset - 42):offset + 110])
    return None


def records(db, body):
    action = body["action"]
    if action in ("loadWorkspace", "storeWorkspace"):
        db.execute("BEGIN IMMEDIATE")
        row = db.execute("SELECT rev, data FROM workspace WHERE id=1").fetchone()
        rev = row[0] if row else 0
        if action == "loadWorkspace":
            return dict(kind="workspaceLoaded", state=json.loads(row[1]) if row else {"version": 1}, rev=rev)
        if body.get("rev") != rev:
            raise Problem("Another window updated this workspace. Reload before saving more changes.")
        state = body.get("state")
        if (not isinstance(state, dict) or state.get("version") != 1
                or not isinstance(state.get("settings"), dict)
                or not isinstance(state.get("projects"), list) or not isinstance(state.get("drafts"), list)):
            raise Problem("Unable to save workspace.")
        if row:
            existing = {p["id"] for p in json.loads(row[1]).get("projects", [])}
            removed = existing - {p["id"] for p in state["projects"]}
            if removed and (body.get("removal") is not True or removed != {body.get("projectID")}):
                raise Problem("Confirm project deletion before saving changes.")
        data = encode(state)
        if len(data) > LIMIT:
            raise Problem("The workspace reached 16 MB. Shorten stored instructions or drafts.")
        db.execute("INSERT OR REPLACE INTO workspace VALUES (1, ?, ?)", (rev + 1, data))
        return dict(kind="workspaceStored", rev=rev + 1)
    if action in ("listSessions", "searchSessions"):
        search = action == "searchSessions"
        query = body.get("query", "")[:200].casefold()
        items, skipped = [], 0
        for data, in db.execute("SELECT data FROM chats"):
            try:
                record = json.loads(data)
                item = search_chat(record, query) if search else summary(record)
                if item:
                    items.append(item)
            except (KeyError, ValueError, TypeError, AttributeError):
                skipped += 1
        if search:
            return dict(kind="searchMatches", key=body["key"], results=items)
        return dict(kind="sessions", items=items, skipped=skipped)
    key = body.get("id", "")
    if not CHAT_ID.fullmatch(key):
        raise Problem("Invalid chat ID.")
    db.execute("BEGIN IMMEDIATE")
    old = db.execute("SELECT data FROM chats WHERE id=?", (key,)).fetchone()
    previous = json.loads(old[0]) if old else None
    if action == "openSession":
        if not previous:
            raise Problem("Chat unavailable.")
        return dict(kind="sessionOpened", record=previous)
    if action == "deleteSession":
        if (body.get("confirmed") is not True or not previous
                or previous.get("updated") != body.get("previous")):
            raise Problem("Confirm deletion of the current saved revision.")
        db.execute("DELETE FROM chats WHERE id=?", (key,))
        return dict(kind="chatDeleted", id=key)
    if action != "saveSession":
        raise Problem("Unknown action.")
    if body.get("previous") != (previous or {}).get("updated"):
        raise Problem("This chat changed elsewhere. Save a separate copy.")
    record = body["record"]
    if not record.get("name") or not record.get("turns") or not record.get("picks"):
        raise Problem("Incomplete chat record.")
    record.update(id=key, version=1, updated=max(int(time.time()*1000), (previous or {}).get("updated", 0) + 1))
    data = encode(record)
    if len(data) > LIMIT:
        raise Problem("The chat exceeds 16 MB. Start another chat.")
    db.execute("INSERT OR REPLACE INTO chats VALUES (?, ?)", (key, data))
    return dict(kind="sessionSaved", item=summary(record))


def database():
    STORE.mkdir(parents=True, mode=0o700, exist_ok=True)
    conn = sqlite3.connect(STORE / "desk.sqlite3", timeout=8)
    conn.execute("PRAGMA secure_delete=ON")
    conn.execute("CREATE TABLE IF NOT EXISTS workspace (id INTEGER PRIMARY KEY, rev INTEGER, data BLOB)")
    conn.execute("CREATE TABLE IF NOT EXISTS chats (id TEXT PRIMARY KEY, data BLOB)")
    return conn


def request(body):
    action = body["action"]
    if action == "status":
        return status()
    if action == "cancel":
        job = body.get("job")
        with JOB_STATE:
            if isinstance(job, str) and job and len(job) <= 64:
                if job == ACTIVE:
                    CANCEL.set()
                else:
                    now = time.monotonic()
                    for key in list(EARLY_STOPS):
                        if EARLY_STOPS[key] <= now:
                            EARLY_STOPS.pop(key)
                    if len(EARLY_STOPS) < 64:
                        EARLY_STOPS[job] = now + 30
        return dict(kind="stopping")
    try:
        with contextlib.closing(database()) as conn, conn:
            result = records(conn, body)
            if action == "deleteSession" or (action == "storeWorkspace" and body.get("removal") is True):
                conn.commit()
                try:
                    conn.execute("VACUUM")
                except sqlite3.Error:
                    result["maintenanceWarning"] = "Deletion saved. Database compaction could not finish."
            return result
    except (Problem, sqlite3.Error, OSError, ValueError, KeyError, TypeError) as exc:
        text = str(exc) if isinstance(exc, Problem) else "Cannot read or save local data. Check storage."
        if action.endswith("Workspace"):
            return dict(kind="workspaceError", text=text)
        return dict(kind="sessionError", action=action, id=body.get("id", ""), text=text)


def asset(path):
    file = ASSETS[path]
    data = file.read_text(encoding="utf-8")
    if file.suffix in (".html", ".js") and path != "/bridge.js":
        # Adapt shared interface labels without changing the native app.
        for old, new in (
                ("Local AI Mac", "Local AI Desk"), ("your Mac account", "your local account"),
                ("this Mac", "this computer"), ("This Mac", "This computer"), ("Match Mac", "Match system"),
                ("folders, paths or instructions", "folders or instructions"),
                ("Drop them here or choose above. Use ⇧⌘G in the picker to enter a path.",
                 "Drop individual files here or use Add folder above."),
                ("refresh or uncheck it", "reconnect or uncheck it"),
                ("refresh, revoke or quit", "revoke, reload or close this tab"),
                ("until quit", "until this tab closes or reloads"), ("until you quit", "until you close or reload this tab"),
                ("end on quit", "end on tab close or reload"), ("on revoke or quit", "on revoke, reload or tab close"),
                ("The new file will be shown in Local AI’s Exports folder in Finder.",
                 "Choose Markdown to download a copy using your browser."),
                ("Exported a new copy to Local AI’s Exports folder.", "Requested a Markdown download. Check your browser."),
                ("Drop files or folders", "Drop individual text files"),
                ("Set model, engine and thinking", "Set model and thinking"),
                ("⇧⌘N", "Alt+Shift+N"), ("⌘ N", "Alt+N"), ("⌘N", "Alt+N"),
                ("⌘L", "Alt+L"), ("⌘E", "Ctrl+Shift+E"), ("⌘?", "F1"), ("⇧ Return", "Shift+Enter"),
                ("⇧⌘O", "Alt+Shift+O"), ("⇧⌘", "Ctrl+Shift+"), ("⌘ ", "Ctrl+"), ("⌘S", "Ctrl+S"), ("⌘O", "Ctrl+O"),
                ("⌘K", "Ctrl+K"), ("⌘,", "Ctrl+,")):
            data = data.replace(old, new)
    if path == "/":
        data = data.replace("connect-src 'none'", "connect-src 'self'")
        data = data.replace("</head>", '<link rel="stylesheet" href="browser.css"></head>')
        data = data.replace('<script src="desk.js">', '<script src="bridge.js"></script>\n<script src="desk.js">')
    return data.encode("utf-8"), TYPES[file.suffix]


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def setup(self):
        super().setup()
        self.connection.settimeout(30)

    def valid_host(self):
        return self.headers.get("Host") == self.server.local_host

    def headers_for(self, mime, size=None):
        self.send_response(200)
        self.send_header("Content-Type", mime + "; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.send_header("Content-Security-Policy", "frame-ancestors 'none'; base-uri 'none'; object-src 'none'")
        if size is not None:
            self.send_header("Content-Length", str(size))
        self.end_headers()

    def do_GET(self):
        if not self.valid_host() or self.path not in ASSETS:
            self.send_error(404)
            return
        data, mime = asset(self.path)
        self.headers_for(mime, len(data))
        self.wfile.write(data)

    def do_POST(self):
        if (not self.valid_host() or self.path != "/api"
                or self.headers.get("Origin") != "http://" + self.server.local_host
                or self.headers.get_content_type() != "application/json"):
            self.send_error(403)
            return
        if self.headers.get("X-Desk-Code") and self.headers.get("Content-Length", "0") == "0":
            key = exchange(self.headers["X-Desk-Code"])
            if not key:
                self.send_error(403)
                return
            data = encode({"key": key})
            self.headers_for("application/json", len(data))
            self.wfile.write(data)
            return
        if not hmac.compare_digest(self.headers.get("X-Desk-Key", "").encode(), TOKEN.encode()):
            self.send_error(403)
            return
        try:
            size = int(self.headers["Content-Length"])
            if not 0 < size <= LIMIT + MIB:
                raise ValueError()
            body = json.loads(self.rfile.read(size))
            if not isinstance(body, dict) or not isinstance(body.get("action"), str):
                raise ValueError()
        except (ValueError, KeyError, TypeError, RecursionError):
            self.send_error(400)
            return
        try:
            if body["action"] == "run":
                self.headers_for("application/x-ndjson")

                def emit(event):
                    self.wfile.write(encode(event) + b"\n")
                    self.wfile.flush()
                run(body, emit)
            else:
                data = encode(request(body))
                self.headers_for("application/json", len(data))
                self.wfile.write(data)
        except (ConnectionError, TimeoutError):
            pass


def print_code():
    print("One-time code (3 minutes). Enter only in that tab:", issue_code(), flush=True)


def refresh_codes(read=input):
    # EOF ends this helper, not the existing local service.
    while True:
        try:
            if read() == "":
                print_code()
        except (EOFError, OSError, ValueError):
            return


def main():
    if not WINDOWS and not sys.platform.startswith("linux"):
        sys.exit("This launcher is for Windows and Linux. Use the native app on macOS.")
    if sys.version_info < (3, 10):
        sys.exit("Install Python 3.10 or later to use Local AI Desk.")
    os.umask(0o077)
    with ThreadingHTTPServer(("127.0.0.1", 0), Handler) as httpd:
        httpd.local_host = "127.0.0.1:" + str(httpd.server_port)
        url = "http://" + httpd.local_host + "/"
        print("Local AI Desk is running. Keep this window open. Press Ctrl+C to stop.")
        print("If the browser did not open, use this private address on this computer only.")
        print(url)
        print_code()
        if sys.stdin and sys.stdin.isatty():
            print("Press Enter here for a fresh code. This replaces any unused code.", flush=True)
            threading.Thread(target=refresh_codes, daemon=True).start()
        threading.Thread(target=webbrowser.open, args=(url,), daemon=True).start()
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            CANCEL.set()


if __name__ == "__main__":
    main()
