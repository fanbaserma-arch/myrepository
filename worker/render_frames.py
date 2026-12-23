"""
Rendert exact dezelfde React/SVG StageScene (?render=1 uit dist/) naar H.264 MP4-chunks
via headless Chrome + ffmpeg image2pipe (geen tweede tekening in Python).
"""

from __future__ import annotations

import functools
import http.server
import os
import socketserver
import subprocess
import threading
from pathlib import Path
from typing import Any, Dict, List

from playwright.sync_api import sync_playwright


class _QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
        return


def _start_dist_server(dist_dir: Path) -> tuple[socketserver.TCPServer, int]:
    handler = functools.partial(_QuietHandler, directory=str(dist_dir))
    httpd = socketserver.TCPServer(("127.0.0.1", 0), handler)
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


def render_chunk_mp4(
    dist_dir: Path,
    fmt: str,
    beats: List[Dict[str, Any]],
    tempo: str,
    beat_durations: List[float],
    start_frame: int,
    end_frame: int,
    out_mp4: Path,
) -> None:
    if not dist_dir.exists():
        raise RuntimeError(f"Map '{dist_dir}' ontbreekt; bouw eerst de frontend (npm run build).")

    width = 1920 if fmt == "16:9" else 1080
    height = 1080 if fmt == "16:9" else 1920
    httpd, port = _start_dist_server(dist_dir)

    ffmpeg_cmd = [
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
        "-f", "image2pipe", "-vcodec", "png", "-framerate", "30", "-i", "-",
        "-c:v", "libx264", "-preset", "fast", "-crf", "18", "-g", "30", "-bf", "0", "-pix_fmt", "yuv420p",
        str(out_mp4),
    ]

    chrome_path = _find_chrome_executable()
    ff_proc = subprocess.Popen(ffmpeg_cmd, stdin=subprocess.PIPE, stderr=subprocess.PIPE)
    assert ff_proc.stdin is not None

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

                stage = page.locator("#render-stage")
                total_chunk_frames = max(1, end_frame - start_frame)
                for offset, f in enumerate(range(start_frame, end_frame), start=1):
                    page.evaluate("(idx) => window.__setFrame(idx)", f)
                    png_bytes = stage.screenshot(type="png", animations="disabled")
                    ff_proc.stdin.write(png_bytes)
                    if offset % 150 == 0 or offset == total_chunk_frames:
                        pct = int(round((offset / total_chunk_frames) * 100))
                        print(f"[Renderer] Frames {offset}/{total_chunk_frames} ({pct}%)", flush=True)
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
