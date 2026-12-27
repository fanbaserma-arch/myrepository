"""
Rendert de vaste StageScene-visuals naar H.264 MP4-chunks.
Standaard gebruikt deze de razendsnelle pure-Python Pillow+NumPy engine (zonder Chrome),
met optionele RENDER_ENGINE=chrome fallback via Playwright + 2D Canvas.
"""

from __future__ import annotations

import http.server
import os
import socketserver
import subprocess
import threading
import time
from pathlib import Path
from typing import Any, Dict, List
from urllib.parse import parse_qs, urlparse

from scene_renderer import render_chunk_pillow_mp4

FRAME_STEP = max(1, int(os.environ.get("RENDER_FRAME_STEP", "2")))
RENDER_ENGINE = os.environ.get("RENDER_ENGINE", "pillow").strip().lower()


class _RenderBridgeServer(socketserver.ThreadingMixIn, socketserver.TCPServer):
    allow_reuse_address = True
    daemon_threads = True


def _make_handler(dist_dir: Path, state: Dict[str, Any]):
    pipe_lock = threading.Lock()

    class _Handler(http.server.SimpleHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def __init__(self, *args: Any, **kwargs: Any) -> None:
            super().__init__(*args, directory=str(dist_dir), **kwargs)

        def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
            return

        def do_POST(self) -> None:  # noqa: N802
            parsed = urlparse(self.path)
            if parsed.path != "/frame":
                body = b"Not found"
                self.send_response(404)
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
                return

            content_len = int(self.headers.get("Content-Length") or "0")
            jpg_bytes = self.rfile.read(content_len) if content_len > 0 else b""
            qs = parse_qs(parsed.query)
            repeat = max(1, int((qs.get("repeat") or ["1"])[0]))

            ff_stdin = state.get("stdin")
            if ff_stdin is None or not jpg_bytes:
                body = b"Stream niet gereed of leeg frame"
                self.send_response(500)
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
                return

            try:
                with pipe_lock:
                    for _ in range(repeat):
                        ff_stdin.write(jpg_bytes)
                    ff_stdin.flush()
                    state["written"] = int(state["written"]) + repeat
                    written = state["written"]
                    total = state["total"]
                    if written >= state["next_log"] or written >= total:
                        elapsed = max(0.1, time.perf_counter() - state["t0"])
                        pct = min(100, int(round((written / max(1, total)) * 100)))
                        fps_eff = written / elapsed
                        eta_s = max(0, int(round((total - written) / max(0.1, fps_eff))))
                        print(
                            f"[Renderer] Frames {written}/{total} ({pct}%) · {elapsed:.0f}s (~{eta_s}s resterend)",
                            flush=True,
                        )
                        state["next_log"] = written + 120
            except Exception as exc:
                err_b = str(exc).encode("utf-8", errors="ignore")
                self.send_response(500)
                self.send_header("Content-Length", str(len(err_b)))
                self.end_headers()
                self.wfile.write(err_b)
                return

            ok_b = b"ok"
            self.send_response(200)
            self.send_header("Content-Length", str(len(ok_b)))
            self.end_headers()
            self.wfile.write(ok_b)

    return _Handler


def _start_bridge_server(dist_dir: Path, state: Dict[str, Any]) -> tuple[_RenderBridgeServer, int]:
    handler_cls = _make_handler(dist_dir, state)
    httpd = _RenderBridgeServer(("127.0.0.1", 0), handler_cls)
    port = httpd.server_address[1]
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    return httpd, port


def _find_chrome_executable() -> str | None:
    for candidate in (
        os.environ.get("CHROME_BIN", ""),
        "/usr/bin/google-chrome",
        "/usr/bin/chromium",
        "/usr/bin/chromium-browser",
    ):
        if candidate and Path(candidate).exists():
            return candidate
    return None


def _render_chunk_chrome_mp4(
    dist_dir: Path,
    fmt: str,
    beats: List[Dict[str, Any]],
    tempo: str,
    beat_durations: List[float],
    start_frame: int,
    end_frame: int,
    out_mp4: Path,
) -> None:
    from playwright.sync_api import sync_playwright

    if not dist_dir.exists():
        raise RuntimeError(f"Map '{dist_dir}' ontbreekt; bouw eerst de frontend (npm run build).")

    width = 1920 if fmt == "16:9" else 1080
    height = 1080 if fmt == "16:9" else 1920
    total_chunk_frames = max(1, end_frame - start_frame)

    ffmpeg_cmd = [
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
        "-f", "image2pipe", "-vcodec", "mjpeg", "-framerate", "30", "-i", "-",
        "-c:v", "libx264", "-preset", "ultrafast", "-crf", "16", "-g", "30", "-bf", "0", "-pix_fmt", "yuv420p",
        str(out_mp4),
    ]

    chrome_path = _find_chrome_executable()
    ff_proc = subprocess.Popen(ffmpeg_cmd, stdin=subprocess.PIPE, stderr=subprocess.PIPE)
    assert ff_proc.stdin is not None

    bridge_state: Dict[str, Any] = {
        "stdin": ff_proc.stdin,
        "written": 0,
        "total": total_chunk_frames,
        "next_log": 120,
        "t0": time.perf_counter(),
    }
    httpd, port = _start_bridge_server(dist_dir, bridge_state)

    try:
        with sync_playwright() as pw:
            launch_kwargs: Dict[str, Any] = {
                "headless": True,
                "args": [
                    "--no-sandbox",
                    "--disable-dev-shm-usage",
                    "--disable-gpu",
                ],
            }
            if chrome_path:
                launch_kwargs["executable_path"] = chrome_path

            browser = pw.chromium.launch(**launch_kwargs)
            try:
                page = browser.new_page(viewport={"width": width, "height": height}, device_scale_factor=1)
                page.goto(f"http://127.0.0.1:{port}/?render=1", wait_until="domcontentloaded", timeout=30000)
                page.wait_for_function("() => typeof window.__initScene === 'function'", timeout=15000)

                page.evaluate(
                    """(cfg) => window.__initScene(cfg)""",
                    {
                        "format": fmt,
                        "beats": beats,
                        "tempo": tempo,
                        "beatDurations": beat_durations,
                    },
                )
                page.evaluate(
                    "() => Promise.race([document.fonts ? document.fonts.ready : Promise.resolve(), new Promise(r => setTimeout(r, 3000))])"
                )

                bridge_state["t0"] = time.perf_counter()
                has_fast_bridge = page.evaluate("() => typeof window.__renderChunk === 'function'")

                if has_fast_bridge:
                    page.set_default_timeout(600_000)
                    page.evaluate(
                        """(opts) => window.__renderChunk(opts)""",
                        {
                            "startFrame": start_frame,
                            "endFrame": end_frame,
                            "step": FRAME_STEP,
                            "postPath": "/frame",
                        },
                    )
                else:
                    written_frames = 0
                    next_log_at = 120
                    for f in range(start_frame, end_frame, FRAME_STEP):
                        page.evaluate("(idx) => window.__setFrame(idx)", f)
                        jpg_bytes = page.screenshot(type="jpeg", quality=92, animations="disabled")
                        repeat = min(FRAME_STEP, end_frame - f)
                        for _ in range(repeat):
                            ff_proc.stdin.write(jpg_bytes)
                        written_frames += repeat
                        if written_frames >= next_log_at or written_frames == total_chunk_frames:
                            elapsed = max(0.1, time.perf_counter() - bridge_state["t0"])
                            pct = int(round((written_frames / total_chunk_frames) * 100))
                            fps_eff = written_frames / elapsed
                            eta_s = max(0, int(round((total_chunk_frames - written_frames) / max(0.1, fps_eff))))
                            print(
                                f"[Renderer] Frames {written_frames}/{total_chunk_frames} ({pct}%) · {elapsed:.0f}s (~{eta_s}s resterend)",
                                flush=True,
                            )
                            next_log_at += 120
            finally:
                browser.close()

        ff_proc.stdin.close()
        stderr_out = (ff_proc.stderr.read() if ff_proc.stderr else b"").decode("utf-8", errors="ignore")
        rc = ff_proc.wait()
        if rc != 0:
            raise RuntimeError(f"ffmpeg chunk render mislukt ({rc}): {stderr_out[:400]}")
    except Exception:
        try:
            ff_proc.kill()
        except Exception:
            pass
        raise
    finally:
        httpd.shutdown()
        httpd.server_close()


def render_chunk_mp4(
    dist_dir: Path,
    fmt: str,
    beats: List[Dict[str, Any]],
    tempo: str,
    beat_durations: List[float],
    start_frame: int,
    end_frame: int,
    out_mp4: Path,
    whisper_words: Optional[List[Dict[str, Any]]] = None,
) -> None:
    if RENDER_ENGINE == "chrome":
        _render_chunk_chrome_mp4(
            dist_dir=dist_dir,
            fmt=fmt,
            beats=beats,
            tempo=tempo,
            beat_durations=beat_durations,
            start_frame=start_frame,
            end_frame=end_frame,
            out_mp4=out_mp4,
        )
        return

    render_chunk_pillow_mp4(
        fmt=fmt,
        beats=beats,
        beat_durations=beat_durations,
        start_frame=start_frame,
        end_frame=end_frame,
        out_mp4=out_mp4,
        frame_step=FRAME_STEP,
        whisper_words=whisper_words,
    )
