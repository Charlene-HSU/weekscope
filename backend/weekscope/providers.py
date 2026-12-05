"""Backend OAuth transports. Provider responses stay in process memory."""

import base64
import hashlib
import secrets
from functools import lru_cache
from urllib.parse import urlencode

import httpx
import jwt

from .config import get_config
from .models import OAuthFlow

GOOGLE_TOKEN = "https://oauth2.googleapis.com/token"
GOOGLE_AUTH = "https://accounts.google.com/o/oauth2/v2/auth"
GITHUB_TOKEN = "https://github.com/login/oauth/access_token"
GITHUB_AUTH = "https://github.com/login/oauth/authorize"
DATA_SCOPES = (
    "openid",
    "https://www.googleapis.com/auth/calendar.calendarlist.readonly",
    "https://www.googleapis.com/auth/calendar.events.freebusy",
    "https://www.googleapis.com/auth/tasks.readonly",
)


class ProviderError(Exception):
    """Safe error boundary around credentials, responses, and provider URLs."""


def callback_url(provider: str, data: bool):
    prefix = "connections" if data else "auth"
    return f"{get_config().public_origin}/api/{prefix}/{provider}/callback"


def credentials(provider: str, data: bool):
    config = get_config()
    if data:
        pair = config.google_data_client_id, config.google_data_client_secret
    elif provider == "google":
        pair = config.google_client_id, config.google_client_secret
    else:
        pair = config.github_client_id, config.github_client_secret
    if not all(pair):
        raise ProviderError()
    return pair


def authorization(flow: OAuthFlow, state: str):
    provider, data = flow.provider, flow.purpose == "data"
    client_id, _ = credentials(provider, data)
    challenge = (
        base64.urlsafe_b64encode(hashlib.sha256(flow.verifier.encode()).digest())
        .decode()
        .rstrip("=")
    )
    params = {
        "client_id": client_id,
        "redirect_uri": callback_url(provider, data),
        "state": state,
        "response_type": "code",
        "code_challenge": challenge,
        "code_challenge_method": "S256",
    }
    if provider == "google":
        params.update(scope=" ".join(DATA_SCOPES) if data else "openid", nonce=flow.nonce)
        if data:
            params.update(access_type="offline", prompt="consent select_account")
        elif flow.purpose != "signin":
            params.update(
                prompt="select_account", max_age="0" if flow.purpose == "reauth" else "3600"
            )
        return GOOGLE_AUTH + "?" + urlencode(params)
    params["scope"] = ""
    if flow.purpose != "signin":
        params["prompt"] = "select_account"
    return GITHUB_AUTH + "?" + urlencode(params)


def exchange(flow: OAuthFlow, code: str) -> dict:
    provider, data = flow.provider, flow.purpose == "data"
    client_id, secret = credentials(provider, data)
    try:
        response = httpx.post(
            GOOGLE_TOKEN if provider == "google" else GITHUB_TOKEN,
            timeout=10,
            headers={"Accept": "application/json"},
            data={
                "client_id": client_id,
                "client_secret": secret,
                "code": code,
                "grant_type": "authorization_code",
                "code_verifier": flow.verifier,
                "redirect_uri": callback_url(provider, data),
            },
        )
        response.raise_for_status()
        body = response.json()
        if not isinstance(body, dict) or not body.get("access_token"):
            raise ProviderError()
        return body
    except (httpx.HTTPError, ValueError) as exc:
        raise ProviderError() from exc


@lru_cache
def signing_keys():
    return jwt.PyJWKClient("https://www.googleapis.com/oauth2/v3/certs", timeout=8)


def google_subject(token: str, audience: str, nonce: str):
    try:
        key = signing_keys().get_signing_key_from_jwt(token).key
        claims = jwt.decode(
            token,
            key,
            algorithms=["RS256"],
            audience=audience,
            issuer=["https://accounts.google.com", "accounts.google.com"],
            options={"require": ["iss", "sub", "aud", "exp", "iat", "nonce"]},
        )
        if claims.get("azp", audience) != audience or not secrets.compare_digest(
            str(claims["nonce"]).encode(), nonce.encode()
        ):
            raise ProviderError()
        if not isinstance(claims["sub"], str) or not 0 < len(claims["sub"]) <= 255:
            raise ProviderError()
        return claims["sub"]
    except (jwt.PyJWTError, TypeError, ValueError) as exc:
        raise ProviderError() from exc


def identity(flow: OAuthFlow, code: str) -> str:
    tokens = exchange(flow, code)
    if flow.provider == "google":
        return google_subject(tokens.get("id_token", ""), get_config().google_client_id, flow.nonce)
    try:
        response = httpx.get(
            "https://api.github.com/user",
            timeout=10,
            headers={
                "Authorization": f"Bearer {tokens['access_token']}",
                "Accept": "application/vnd.github+json",
            },
        )
        response.raise_for_status()
        uid = response.json()["id"]
        if type(uid) is not int or uid <= 0:
            raise ProviderError()
        return str(uid)
    except (httpx.HTTPError, KeyError, TypeError, ValueError) as exc:
        raise ProviderError() from exc
