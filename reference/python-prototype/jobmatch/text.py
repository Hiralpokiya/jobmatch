"""Small text helpers used by the source adapters."""
import html
import re

_TAG = re.compile(r"<[^>]+>")
_SPACE = re.compile(r"\s+")


def html_to_text(raw: str | None) -> str:
    """Turn (possibly entity-escaped) HTML into plain, single-spaced text."""
    if not raw:
        return ""
    text = html.unescape(raw)          # Greenhouse escapes its HTML once
    text = _TAG.sub(" ", text)
    text = html.unescape(text)
    return _SPACE.sub(" ", text).strip()


def looks_remote(*parts: str | None) -> bool:
    return any(p and "remote" in p.lower() for p in parts)
