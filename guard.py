"""Small request guards for the public site: id validation and in-memory rate limits.

Added December 14, 2026 after a security review. The limits are per gunicorn worker (no shared
store), so with two workers the effective ceiling is up to twice the number given. That is fine
for their purpose: stopping password guessing and disk-filling floods, not exact metering.
"""

import re
import threading
import time
from collections import defaultdict, deque

# Puzzle ids end up in URLs, inline scripts and a file name (data/puzzles/<id>.json).
# Every id in the corpus on December 14, 2026 fits this pattern (letters, digits, _ - space).
_PUZZLE_ID_RE = re.compile(r"[A-Za-z0-9](?:[A-Za-z0-9_\- ]{0,62}[A-Za-z0-9_\-])?")
# Variant names and mask labels are shown in admin tables; a little more room (dots, commas).
_LABEL_RE = re.compile(r"[A-Za-z0-9][A-Za-z0-9_\-., ]{0,63}")


def valid_puzzle_id(pid):
    return isinstance(pid, str) and _PUZZLE_ID_RE.fullmatch(pid) is not None


def valid_label(label):
    return isinstance(label, str) and _LABEL_RE.fullmatch(label) is not None


class RateLimiter:
    """Sliding-window counter: at most `limit` hits per `window` seconds per key."""

    def __init__(self, limit, window):
        self.limit = limit
        self.window = window
        self._hits = defaultdict(deque)
        self._lock = threading.Lock()

    def _trim(self, q, now):
        while q and now - q[0] > self.window:
            q.popleft()

    def blocked(self, key):
        """True if the key is at its limit. Does not count a hit."""
        now = time.monotonic()
        with self._lock:
            q = self._hits.get(key)
            if not q:
                return False
            self._trim(q, now)
            return len(q) >= self.limit

    def hit(self, key):
        """Count a hit; True if the key was already at its limit (the hit is still counted)."""
        now = time.monotonic()
        with self._lock:
            q = self._hits[key]
            self._trim(q, now)
            over = len(q) >= self.limit
            q.append(now)
            if len(self._hits) > 20000:  # keep memory bounded under a flood of distinct keys
                for k in [k for k, v in self._hits.items() if not v or now - v[-1] > self.window]:
                    del self._hits[k]
            return over

    def reset(self, key):
        with self._lock:
            self._hits.pop(key, None)
