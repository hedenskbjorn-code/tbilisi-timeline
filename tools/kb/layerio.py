"""Byte-exact reading/writing of layer JSON files for the knowledge base.

sniff(raw_bytes) -> (obj, fmt)   fmt describes how to write obj back to the same bytes, or None.
render(obj, fmt) -> bytes
Formats: "std"   json.dumps(indent, separators, ensure_ascii) [+ final newline] [+ CRLF]
         "lines" {"<key>": [<item per line>]} with per-line indents (hand-formatted files)
"""
import hashlib
import json

STD_CANDIDATES = [
    (i, s, a)
    for i in (None, 1, 2, 3, 4, "\t")
    for s in ((",", ":"), (", ", ": "), (",", ": "))
    for a in (False, True)
    if not (i is not None and s == (",", ":"))
]


def sha256(b):
    return hashlib.sha256(b.replace(b"\r\n", b"\n")).hexdigest()


def _std_text(obj, indent, seps, ascii_):
    return json.dumps(obj, indent=indent, separators=tuple(seps), ensure_ascii=ascii_)


def sniff(raw):
    """Return (obj, fmt). fmt is None when no known layout reproduces the bytes."""
    if raw.startswith(b"\xef\xbb\xbf"):
        return json.loads(raw[3:].decode("utf-8")), None
    eol = "\r\n" if b"\r\n" in raw else "\n"
    text = raw.decode("utf-8").replace("\r\n", "\n")
    final_nl = text.endswith("\n")
    obj = json.loads(text)
    for indent, seps, ascii_ in STD_CANDIDATES:
        if _std_text(obj, indent, seps, ascii_) + ("\n" if final_nl else "") == text:
            return obj, {"mode": "std", "indent": indent, "separators": list(seps), "ensure_ascii": ascii_,
                         "eol": eol, "final_newline": final_nl}
    fmt = _sniff_lines(obj, text, eol, final_nl)
    return obj, fmt


def _sniff_lines(obj, text, eol, final_nl):
    """{"key": [\n  {item},\n ... {item}\n]}  one item per line, indent may vary per line."""
    if not (isinstance(obj, dict) and len(obj) == 1):
        return None
    key = next(iter(obj))
    items = obj[key]
    if not isinstance(items, list) or not items:
        return None
    lines = (text[:-1] if final_nl else text).split("\n")
    head = '{' + json.dumps(key, ensure_ascii=False) + ': ['
    if len(lines) != len(items) + 2 or lines[0] != head or lines[-1] != "]}":
        return None
    indents = []
    for i, it in enumerate(items):
        ln = lines[i + 1]
        body = json.dumps(it, ensure_ascii=False) + ("," if i < len(items) - 1 else "")
        ind = len(ln) - len(ln.lstrip(" "))
        if ln != " " * ind + body:
            return None
        indents.append(ind)
    default = max(set(indents), key=indents.count)
    exceptions = {str(i): v for i, v in enumerate(indents) if v != default}
    return {"mode": "lines", "key": key, "default_indent": default, "indent_exceptions": exceptions,
            "eol": eol, "final_newline": final_nl}


def render(obj, fmt):
    if fmt["mode"] == "std":
        text = _std_text(obj, fmt["indent"], fmt["separators"], fmt["ensure_ascii"])
    elif fmt["mode"] == "lines":
        key, items = fmt["key"], obj[fmt["key"]]
        ex = fmt.get("indent_exceptions", {})
        parts = []
        for i, it in enumerate(items):
            ind = ex.get(str(i), fmt["default_indent"])
            parts.append(" " * ind + json.dumps(it, ensure_ascii=False) + ("," if i < len(items) - 1 else ""))
        text = "{" + json.dumps(key, ensure_ascii=False) + ": [\n" + "\n".join(parts) + "\n]}"
    else:
        raise ValueError(f"unknown format {fmt['mode']}")
    if fmt["final_newline"]:
        text += "\n"
    if fmt["eol"] == "\r\n":
        text = text.replace("\n", "\r\n")
    return text.encode("utf-8")


def get_path(obj, path):
    for p in path:
        obj = obj[p]
    return obj


def set_path(obj, path, value):
    for p in path[:-1]:
        obj = obj[p]
    obj[path[-1]] = value
