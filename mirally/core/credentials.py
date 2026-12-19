"""Current-user credential protection shared by product owners and runtimes."""

from __future__ import annotations

import base64
import ctypes
import os


class CredentialError(ValueError):
    """The credential could not be protected or recovered."""


class CredentialProtector:
    """No machine/user paths are embedded in the stored value."""
    @staticmethod
    def is_protected(value):
        return isinstance(value, str) and value.startswith(("dpapi:", "owner-only:"))

    def protect(self, text):
        if os.name != "nt":
            return "owner-only:" + base64.b64encode(text.encode("utf-8")).decode("ascii")
        return "dpapi:" + base64.b64encode(self._crypt(text.encode("utf-8"), False)).decode("ascii")

    def unprotect(self, value):
        prefix, _, encoded = value.partition(":")
        try:
            raw = base64.b64decode(encoded, validate=True)
            if prefix == "dpapi" and os.name == "nt":
                raw = self._crypt(raw, True)
            elif prefix != "owner-only" or os.name == "nt":
                raise CredentialError("Credential belongs to another user or platform")
            return raw.decode("utf-8")
        except (ValueError, UnicodeError):
            raise CredentialError("Credential cannot be read") from None

    @staticmethod
    def _crypt(data, decrypt):
        from ctypes import wintypes
        class Blob(ctypes.Structure):
            _fields_ = [("size", wintypes.DWORD), ("data", ctypes.POINTER(ctypes.c_ubyte))]
        buffer = (ctypes.c_ubyte * len(data)).from_buffer_copy(data)
        source = Blob(len(data), buffer)
        target = Blob()
        crypt32 = ctypes.WinDLL("crypt32", use_last_error=True)
        kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
        # CRYPTPROTECT_UI_FORBIDDEN; no LOCAL_MACHINE flag, so current-user only.
        if decrypt:
            okay = crypt32.CryptUnprotectData(ctypes.byref(source), None, None, None, None, 1, ctypes.byref(target))
        else:
            okay = crypt32.CryptProtectData(ctypes.byref(source), None, None, None, None, 1, ctypes.byref(target))
        if not okay:
            raise CredentialError("Windows credential protection failed")
        try:
            return ctypes.string_at(target.data, target.size)
        finally:
            kernel32.LocalFree.argtypes = [ctypes.c_void_p]
            kernel32.LocalFree(ctypes.cast(target.data, ctypes.c_void_p))
