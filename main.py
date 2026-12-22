import os
import subprocess
import sys
import threading
import time
from pathlib import Path

from flask import Flask, jsonify, request, send_from_directory

BASE_DIR = Path(__file__).resolve().parent
SCRIPT_PATH = BASE_DIR / "virtual_mouse.py"

app = Flask(__name__, static_folder=str(BASE_DIR / "static"), static_url_path="/static")

_proc_lock = threading.Lock()
_proc = None
_proc_started_at = None
_last_exit_code = None
_python_probe_cache = {"exe": None, "deps_ready": False, "checked_at": 0.0}
_PROBE_TTL_SEC = 30.0


def _is_local_request():
    remote = (request.remote_addr or "").strip()
    return remote in ("127.0.0.1", "::1", "::ffff:127.0.0.1")


def _python_has_cv_deps(python_exe):
    try:
        out = subprocess.run(
            [str(python_exe), "-c", "import cv2, mediapipe, pyautogui"],
            capture_output=True,
            timeout=6,
            check=False,
        )
        return out.returncode == 0
    except Exception:
        return False


def _resolve_desktop_python(force=False):
    now = time.time()
    if (
        not force
        and _python_probe_cache["exe"] is not None
        and (now - _python_probe_cache["checked_at"]) < _PROBE_TTL_SEC
    ):
        return _python_probe_cache["exe"], _python_probe_cache["deps_ready"]

    candidates = [
        Path(sys.executable),
        BASE_DIR / "venv" / "Scripts" / "python.exe",
        BASE_DIR / "venv" / "bin" / "python",
        BASE_DIR / ".venv" / "Scripts" / "python.exe",
        BASE_DIR / ".venv" / "bin" / "python",
    ]
    seen = set()
    chosen = Path(sys.executable)
    ready = False
    for candidate in candidates:
        key = str(candidate).lower()
        if key in seen or not candidate.exists():
            continue
        seen.add(key)
        if _python_has_cv_deps(candidate):
            chosen = candidate
            ready = True
            break

    _python_probe_cache["exe"] = chosen
    _python_probe_cache["deps_ready"] = ready
    _python_probe_cache["checked_at"] = now
    return chosen, ready


def _refresh_process_state():
    global _proc, _proc_started_at, _last_exit_code
    if _proc is not None:
        code = _proc.poll()
        if code is not None:
            _last_exit_code = code
            _proc = None
            _proc_started_at = None


@app.route("/")
def home():
    return send_from_directory(str(BASE_DIR), "index.html")


@app.route("/api/status")
def api_status():
    with _proc_lock:
        _refresh_process_state()
        running = _proc is not None
        pid = _proc.pid if running else None
        uptime_sec = round(time.time() - _proc_started_at, 1) if (running and _proc_started_at) else 0
        exit_code = _last_exit_code

    is_local = _is_local_request()
    desktop_python, deps_ready = _resolve_desktop_python() if is_local else (None, False)

    return jsonify(
        {
            "ok": True,
            "mode": "local" if is_local else "cloud",
            "is_local": is_local,
            "desktop_available": bool(is_local and SCRIPT_PATH.exists() and deps_ready),
            "deps_ready": deps_ready,
            "running": running,
            "pid": pid,
            "uptime_sec": uptime_sec,
            "last_exit_code": exit_code,
            "python_executable": str(desktop_python) if desktop_python else None,
            "screenshots_dir": str(Path.home() / "Pictures" / "GestureScreenshots") if is_local else None,
            "script_exists": SCRIPT_PATH.exists(),
        }
    )


def _start_desktop_process(options=None):
    global _proc, _proc_started_at, _last_exit_code
    options = options or {}

    if not _is_local_request():
        return (
            jsonify(
                {
                    "ok": False,
                    "error": "Desktop OS mouse control is only available when running Flask locally. Use the Live Browser Lab online!",
                }
            ),
            403,
        )

    if not SCRIPT_PATH.exists():
        return jsonify({"ok": False, "error": "virtual_mouse.py was not found."}), 404

    with _proc_lock:
        _refresh_process_state()
        if _proc is not None:
            return jsonify({"ok": True, "already_running": True, "pid": _proc.pid, "message": "Virtual Mouse is already running."})

        py_exe, deps_ready = _resolve_desktop_python(force=True)
        if not deps_ready:
            return (
                jsonify(
                    {
                        "ok": False,
                        "error": "Desktop CV dependencies (opencv-python, mediapipe, pyautogui) are missing. Run: pip install -r requirements.txt",
                    }
                ),
                400,
            )

        try:
            camera = max(0, min(8, int(options.get("camera", 0))))
            smoothing = max(1.0, min(20.0, float(options.get("smoothing", 5.0))))
            margin = max(20, min(180, int(options.get("margin", 100))))
            sensitivity = max(0.5, min(2.5, float(options.get("sensitivity", 1.0))))
        except (TypeError, ValueError):
            return jsonify({"ok": False, "error": "Invalid numeric launcher option."}), 400

        cmd = [
            str(py_exe),
            str(SCRIPT_PATH),
            "--camera",
            str(camera),
            "--smoothing",
            str(smoothing),
            "--margin",
            str(margin),
            "--sensitivity",
            str(sensitivity),
        ]
        _proc = subprocess.Popen(cmd, cwd=str(BASE_DIR))
        _proc_started_at = time.time()
        _last_exit_code = None
        return jsonify(
            {
                "ok": True,
                "running": True,
                "pid": _proc.pid,
                "message": "GestureFlow Virtual Mouse started.",
            }
        )


@app.route("/api/start", methods=["POST"])
def api_start():
    payload = request.get_json(silent=True) or {}
    return _start_desktop_process(payload)


@app.route("/api/stop", methods=["POST"])
def api_stop():
    global _proc, _proc_started_at, _last_exit_code
    if not _is_local_request():
        return jsonify({"ok": False, "error": "Forbidden on remote host."}), 403

    with _proc_lock:
        _refresh_process_state()
        if _proc is None:
            return jsonify({"ok": True, "running": False, "message": "Virtual Mouse is not running."})

        proc = _proc
        proc.terminate()
        try:
            _last_exit_code = proc.wait(timeout=3)
        except subprocess.TimeoutExpired:
            proc.kill()
            _last_exit_code = proc.wait(timeout=2)
        _proc = None
        _proc_started_at = None
        return jsonify({"ok": True, "running": False, "exit_code": _last_exit_code, "message": "Virtual Mouse stopped."})


# Backwards-compatible alias for the original frontend route
@app.route("/run-gesture-script", methods=["GET", "POST"])
def run_gesture():
    return _start_desktop_process()


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "5000"))
    debug = os.environ.get("FLASK_DEBUG", "0") == "1"
    app.run(host="127.0.0.1", port=port, debug=debug)
