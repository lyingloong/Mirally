"""Complete clipboard reads with an isolated deadline and sequence checks."""

import re
import sys

from .worker_call import call_worker


class WindowsClipboardSource:
    available = sys.platform == "win32"

    def __init__(self, *, python_executable=None):
        self.python_executable = python_executable or sys.executable

    def read(self, *, sequence: int = 0, after_sequence: int = 0,
             timeout_ms: int = 1500, max_chars: int = 12000) -> dict:
        if not self.available:
            return {"status": "unavailable", "missing_reasons": ["not_windows"]}
        call = call_worker(
            [self.python_executable, "-m", "mirally.platform.activity.clipboard_worker",
             "--sequence", str(sequence), "--after-sequence", str(after_sequence),
             "--max-chars", str(max_chars)], timeout_ms, min_timeout_ms=0,
        )
        if call.kind == "timeout":
            return {"status": "timeout", "missing_reasons": ["worker_deadline"]}
        if call.kind != "ok":
            reason = {"start_failure": "worker_start", "exit": "worker_exit",
                      "invalid": "invalid_worker_response"}[call.kind]
            return {"status": "error", "missing_reasons": [reason]}
        value = call.payload
        reasons = value.get("missing_reasons", [])
        if not isinstance(reasons, list) or any(
            not isinstance(reason, str) or not re.fullmatch(r"[a-z][a-z0-9_]{0,79}", reason)
            for reason in reasons
        ):
            return {"status": "error", "missing_reasons": ["invalid_worker_response"]}
        value["text"] = str(value.get("text", "")) if value.get("status") == "ok" else None
        return value
