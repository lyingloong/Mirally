"""Bounded one-shot worker transport for platform activity adapters."""

from __future__ import annotations

import json
import os
import subprocess
import time
from dataclasses import dataclass
from typing import Any, Optional, Sequence


@dataclass(frozen=True)
class WorkerCallResult:
    kind: str
    duration_ms: float
    payload: Optional[dict[str, Any]] = None
    error_type: Optional[str] = None
    output_encoding_error: bool = False


def call_worker(command: Sequence[str], timeout_ms: int, *, min_timeout_ms: int = 100) -> WorkerCallResult:
    """Run one worker and accept a complete JSON object only on successful exit."""
    started = time.monotonic()

    def elapsed() -> float:
        return (time.monotonic() - started) * 1000

    startupinfo = None
    creationflags = 0
    if os.name == "nt":
        creationflags = subprocess.CREATE_NO_WINDOW
        startupinfo = subprocess.STARTUPINFO()
        startupinfo.dwFlags |= subprocess.STARTF_USESHOWWINDOW
        startupinfo.wShowWindow = 0
    try:
        process = subprocess.Popen(
            command, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
            creationflags=creationflags,
            startupinfo=startupinfo, env={**os.environ, "PYTHONIOENCODING": "utf-8"},
        )
    except (OSError, ValueError) as error:
        return WorkerCallResult("start_failure", elapsed(), error_type=type(error).__name__)
    try:
        output, stderr = process.communicate(timeout=max(min_timeout_ms, timeout_ms) / 1000.0)
    except (OSError, subprocess.TimeoutExpired) as error:
        try:
            process.kill()
        except OSError:
            pass
        try:
            process.communicate(timeout=0.5)
        except (OSError, subprocess.TimeoutExpired):
            try:
                process.wait(timeout=0.5)
            except (OSError, subprocess.TimeoutExpired):
                pass
        kind = "timeout" if isinstance(error, subprocess.TimeoutExpired) else "invalid"
        return WorkerCallResult(kind, elapsed())
    if process.returncode != 0:
        return WorkerCallResult("exit", elapsed(), output_encoding_error=b"UnicodeEncodeError" in (stderr or b""))
    try:
        payload = json.loads(output.decode("utf-8"))
        if not isinstance(payload, dict):
            raise ValueError("worker response must be an object")
    except UnicodeError:
        return WorkerCallResult("invalid", elapsed(), output_encoding_error=True)
    except (TypeError, ValueError):
        return WorkerCallResult("invalid", elapsed())
    return WorkerCallResult("ok", elapsed(), payload=payload)
