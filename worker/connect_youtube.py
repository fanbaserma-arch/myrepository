"""
Eenmalig lokaal hulpscript om een YouTube Refresh Token op te halen voor een
specifiek Google-account (bijv. shivangoat@gmail.com), zodat de GitHub Actions
Autopilot 24/7 zonder Colab en zonder verlopen sessies kan analyseren en posten.

Gebruik (lokaal op je pc):
  python worker/connect_youtube.py

Benodigd:
  - Client ID en Client Secret van een Google Cloud "Desktop app" OAuth-client
    (met YouTube Data API v3 en YouTube Analytics API ingeschakeld).
"""

from __future__ import annotations

import os
import secrets
import sys
import urllib.parse
import webbrowser
from http.server import BaseHTTPRequestHandler, HTTPServer
from typing import Dict, Optional

import requests

SCOPES = [
    "https://www.googleapis.com/auth/youtube.readonly",
    "https://www.googleapis.com/auth/youtube.upload",
    "https://www.googleapis.com/auth/yt-analytics.readonly",
]
AUTH_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth"
TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token"
REDIRECT_PORT = 8765
REDIRECT_URI = f"http://127.0.0.1:{REDIRECT_PORT}/callback"


def build_auth_url(client_id: str, state: str, login_hint: str = "") -> str:
    params: Dict[str, str] = {
        "client_id": client_id.strip(),
        "redirect_uri": REDIRECT_URI,
        "response_type": "code",
        "scope": " ".join(SCOPES),
        "access_type": "offline",
        "prompt": "consent select_account",
        "state": state,
    }
    if login_hint.strip():
        params["login_hint"] = login_hint.strip()
    return f"{AUTH_ENDPOINT}?{urllib.parse.urlencode(params)}"


def exchange_code_for_tokens(client_id: str, client_secret: str, code: str) -> Dict[str, str]:
    r = requests.post(
        TOKEN_ENDPOINT,
        data={
            "client_id": client_id.strip(),
            "client_secret": client_secret.strip(),
            "code": code.strip(),
            "redirect_uri": REDIRECT_URI,
            "grant_type": "authorization_code",
        },
        timeout=30,
    )
    if r.status_code >= 400:
        raise RuntimeError(f"Token ophalen mislukt ({r.status_code}): {r.text[:300]}")
    return r.json()


def _verify_channel_title(access_token: str) -> str:
    r = requests.get(
        "https://www.googleapis.com/youtube/v3/channels",
        params={"part": "snippet", "mine": "true"},
        headers={"Authorization": f"Bearer {access_token}"},
        timeout=20,
    )
    if r.status_code != 200:
        return "(kanaalnaam kon niet worden geverifieerd)"
    items = r.json().get("items") or []
    return str(items[0]["snippet"]["title"]) if items else "(geen YouTube-kanaal gevonden op dit account)"


def main() -> int:
    client_id = os.environ.get("YOUTUBE_CLIENT_ID") or input("Plak je YOUTUBE_CLIENT_ID: ").strip()
    client_secret = os.environ.get("YOUTUBE_CLIENT_SECRET") or input("Plak je YOUTUBE_CLIENT_SECRET: ").strip()
    login_hint = os.environ.get("YOUTUBE_LOGIN_HINT") or input("Google-account (Enter voor shivangoat@gmail.com): ").strip() or "shivangoat@gmail.com"

    if not client_id or not client_secret:
        print("Client ID en Client Secret zijn verplicht.", flush=True)
        return 1

    state = secrets.token_urlsafe(24)
    received: Dict[str, Optional[str]] = {"code": None, "state": None, "error": None}

    class _CallbackHandler(BaseHTTPRequestHandler):
        def do_GET(self) -> None:  # noqa: N802
            parsed = urllib.parse.urlparse(self.path)
            qs = urllib.parse.parse_qs(parsed.query)
            received["code"] = (qs.get("code") or [None])[0]
            received["state"] = (qs.get("state") or [None])[0]
            received["error"] = (qs.get("error") or [None])[0]

            body = (
                "<h2>Gelukt! Je mag dit venster sluiten en teruggaan naar de terminal.</h2>"
                if received["code"]
                else f"<h2>Mislukt: {received['error'] or 'geen code ontvangen'}</h2>"
            )
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.end_headers()
            self.wfile.write(body.encode("utf-8"))

        def log_message(self, format: str, *args: object) -> None:  # noqa: A002
            return

    auth_url = build_auth_url(client_id, state, login_hint)
    print(f"\n1. Open deze link in je browser (kies {login_hint}):\n\n{auth_url}\n", flush=True)
    try:
        webbrowser.open(auth_url)
    except Exception:
        pass

    server = HTTPServer(("127.0.0.1", REDIRECT_PORT), _CallbackHandler)
    print("2. Wachten op goedkeuring in je browser...", flush=True)
    server.handle_request()
    server.server_close()

    if received["error"]:
        print(f"Fout ontvangen van Google: {received['error']}", flush=True)
        return 1
    if not received["code"] or received["state"] != state:
        print("Ongeldige of ontbrekende autorisatiereactie.", flush=True)
        return 1

    tokens = exchange_code_for_tokens(client_id, client_secret, received["code"])
    refresh_token = tokens.get("refresh_token")
    access_token = tokens.get("access_token")
    if not refresh_token:
        print("Geen refresh_token ontvangen. Verwijder eerdere toegang in je Google-account en probeer opnieuw.", flush=True)
        return 1

    channel_title = _verify_channel_title(access_token) if access_token else "(onbekend)"
    print("\n=== Gekoppeld! ===")
    print(f"Kanaal: {channel_title}")
    print("\nZet deze waarden éénmalig in GitHub -> Settings -> Secrets and variables -> Actions:")
    print(f"YOUTUBE_CLIENT_ID     = {client_id}")
    print(f"YOUTUBE_CLIENT_SECRET = (je gekozen client secret)")
    print(f"YOUTUBE_REFRESH_TOKEN = {refresh_token}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
