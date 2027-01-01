"""Server-only snapshot storage for Bisca. No browser credentials."""
import json
import os
import time
from urllib.request import Request, urlopen
from urllib.parse import urlencode

class StorageError(Exception):
    pass

def enabled():
    return bool(os.environ.get("BISCA_SUPABASE_URL") and os.environ.get("BISCA_SUPABASE_KEY"))

def request(method, params=None, payload=None):
    base = os.environ.get("BISCA_SUPABASE_URL", "").rstrip("/")
    key = os.environ.get("BISCA_SUPABASE_KEY", "")
    if not base.startswith("https://") or not key:
        raise StorageError("Snapshot storage not configured")
    url = base + "/rest/v1/bisca_room_snapshots"
    if params:
        url += "?" + urlencode(params)
    headers = {"apikey": key, "Content-Type": "application/json",
               "Prefer": "resolution=merge-duplicates,return=minimal"}
    if not key.startswith("sb_secret_"):
        headers["Authorization"] = "Bearer " + key
    try:
        with urlopen(Request(url, data=None if payload is None else json.dumps(payload).encode(),
                             headers=headers, method=method), timeout=5) as response:
            raw = response.read()
            return json.loads(raw) if raw else None
    except Exception:
        raise StorageError("Snapshot storage unavailable") from None

def encode(room):
    state = {k:v for k,v in room.items() if k not in ("call", "_seen", "next_deadline")}
    state["bot_seen"] = sorted(state.get("bot_seen", ()))
    reference = state.get("pause_start", time.monotonic()) if state.get("paused") else time.monotonic()
    if state.get("trick_deadline") is not None:
        state["trick_deadline"] = max(0, state["trick_deadline"] - reference)
    state.pop("pause_start", None)
    return state

def decode(state):
    room = dict(state)
    now = time.monotonic()
    room["bot_seen"] = set(room.get("bot_seen", ()))
    room.pop("next_deadline", None)  # Discard countdowns from older snapshots.
    if room.get("trick_deadline") is not None:
        room["trick_deadline"] += now
    if room.get("paused"):
        room["pause_start"] = now
    room["call"] = {"mode":[None,None],"last":[0,0],"epoch":0,"seq":0,"messages":[[],[]]}
    return room

def save(room):
    from datetime import datetime, timezone
    request("POST", {"on_conflict":"room_id"}, {"room_id":room["id"],"state":encode(room),
            "updated_at":datetime.now(timezone.utc).isoformat(),"schema_version":1})

def load(room_id):
    rows = request("GET", {"room_id":"eq."+room_id,"select":"state,schema_version","limit":"1"})
    if not rows:
        return None
    if rows[0]["schema_version"] != 1:
        raise StorageError("Unsupported snapshot version")
    return decode(rows[0]["state"])

def delete(room_id):
    request("DELETE", {"room_id":"eq."+room_id})
