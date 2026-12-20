"""Bounded, offline extraction of explicitly supplied document bytes."""
from __future__ import annotations

import base64
import io
import json
import re
from pathlib import Path
import sys
import zipfile
from xml.etree import ElementTree

MAX_TEXT = 100_000
_DIAGNOSTIC_TYPES = (RuntimeError, TypeError, LookupError, OSError, AttributeError,
                     ArithmeticError, MemoryError, AssertionError)


class MaterialLimitError(ValueError):
    """Mirally refused the material under its own budget or entity policy.

    Deliberate refusals (byte budget, expansion budget, external entities) report their
    own reason instead of claiming a parse failure, and staying a ``ValueError`` keeps
    the existing INVALID_PARAMS receipt on the product worker.
    """


def parse_failure(error: Exception) -> dict:
    """Bounded material-state result shared by the upload worker and workspace reads.

    A limit rejection reports its reason; a damaged, half-downloaded or renamed document
    names the parser that gave up. Both are material state the user can act on, not a
    product fault, so neither entry point leaks a raw exception upward.
    """
    if isinstance(error, MaterialLimitError):
        return {"status": "error", "note": str(error)[:200]}
    return {"status": "error", "note": f"材料解析失败（{type(error).__name__}），请换用文本或图片。"}


def _reported_by_parsers(error: BaseException) -> bool:
    """Did a document parser report this failure about the bytes it was handed?

    Damaged containers, malformed XML and truncated PDF streams each report their own
    way; a plain ``ValueError`` counts too, because that is how the bundled parsers and
    decoders report malformed input — which is exactly why Mirally's own limit is the
    dedicated ``MaterialLimitError`` above. pypdf raises its own hierarchy from
    ``Exception``, so its package names the report. Anything else is an unexpected
    runtime failure, which keeps a diagnostic line in the worker log.
    """
    if isinstance(error, (zipfile.BadZipFile, zipfile.LargeZipFile, ElementTree.ParseError, ValueError)):
        return True
    return type(error).__module__.split(".", 1)[0] in {"pypdf", "PyPDF2"}


def extract(name: str, data: bytes) -> dict:
    suffix = Path(name).suffix.lower()
    if len(data) > 8 * 1024 * 1024:
        raise MaterialLimitError("材料超过 8 MiB 上限")
    text = None
    if suffix in {".txt", ".md", ".csv", ".json", ".jsonl", ".log", ".html", ".htm", ".xml", ".yaml", ".yml", ".py", ".js", ".ts", ".css", ".svg"}:
        encodings = ("utf-16",) if data.startswith((b"\xff\xfe", b"\xfe\xff")) else ("utf-8-sig", "gb18030")
        for encoding in encodings:
            try:
                text = data.decode(encoding)
                break
            except UnicodeError:
                continue
        if text is None or "\x00" in text:
            return {"status": "unsupported", "note": "无法按支持的文本编码读取，请导出为 UTF-8 文本。"}
    elif suffix in {".docx", ".pptx", ".xlsx"}:
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            names = [value for value in archive.namelist() if
                     value == "word/document.xml" or value == "xl/sharedStrings.xml" or
                     value.startswith("xl/worksheets/") and value.endswith(".xml") or
                     value.startswith("ppt/slides/slide") and value.endswith(".xml")]
            if len(names) > 300 or sum(archive.getinfo(value).file_size for value in names) > 24 * 1024 * 1024:
                raise MaterialLimitError("文档展开内容超过解析上限")
            parts = []
            for value in sorted(names, key=lambda name: [int(part) if part.isdigit() else part for part in re.split(r"(\d+)", name)]):
                raw = archive.read(value)
                declarations = raw.replace(b"\x00", b"").upper()
                if b"<!DOCTYPE" in declarations or b"<!ENTITY" in declarations:
                    raise MaterialLimitError("不支持含外部实体的文档")
                tree = ElementTree.fromstring(raw)
                parts.append(" ".join(node.text or "" for node in tree.iter() if node.tag.rsplit("}", 1)[-1] in {"t", "v"}))
            text = "\n".join(parts)
            if suffix == ".xlsx":
                return {"status": "partial", "text": text[:MAX_TEXT], "truncated": len(text) > MAX_TEXT,
                        "note": "工作表文字与单元格值；共享字符串索引、样式和公式关系未重建，不能据此声称精确表格计算。"}
            if suffix == ".pptx":
                return {"status": "partial", "text": text[:MAX_TEXT], "truncated": len(text) > MAX_TEXT,
                        "note": "按幻灯片文件序号提取文字；未重建自定义页序、布局、图形和备注。"}
    elif suffix == ".pdf":
        try:
            from pypdf import PdfReader
        except ImportError:
            return {"status": "unsupported", "note": "PDF 解析需要 requirements-framework.txt 中的 pypdf；扫描页需另行 OCR。"}
        reader = PdfReader(io.BytesIO(data))
        if reader.is_encrypted:
            return {"status": "unsupported", "note": "加密 PDF 需先解密。"}
        # Page numbers follow the physical PDF page, starting at 1, so quoted
        # answers and search hits cite the same page the reader sees.
        pages: list[dict] = []
        parts: list[str] = []
        used = 0
        budget_reached = False
        for index, page in enumerate(reader.pages[:100], 1):
            remaining = MAX_TEXT - used
            if remaining <= 0:
                budget_reached = True
                break
            page_text = (page.extract_text() or "").strip()
            page_truncated = len(page_text) > remaining
            if page_truncated:
                page_text = page_text[:remaining]
            used += len(page_text)
            entry = {"page": index, "text": page_text}
            if page_truncated:
                entry["truncated"] = True
            pages.append(entry)
            parts.append(f"【第 {index} 页】\n{page_text}")
            if page_truncated:
                budget_reached = True
                break
        truncated = budget_reached or len(reader.pages) > 100
        if not used:
            return {"status": "unsupported", "pages": pages, "truncated": truncated,
                    "note": "PDF 未提取到文字，扫描页需另行 OCR。" + ("提取范围已截断。" if truncated else "")}
        return {"status": "partial", "text": "\n\n".join(parts), "truncated": truncated, "pages": pages,
                "note": "最多前 100 页文字，正文按物理页码标注【第 N 页】。扫描画面、图表和排版未读取。"}
    else:
        return {"status": "unsupported", "note": "材料已保存，但此格式尚未自动解析；音视频需要已配置的转写能力，不能当作已听过或看过。"}
    return {"status": "ready", "text": text[:MAX_TEXT], "truncated": len(text) > MAX_TEXT}


def parse_material(name: str, data: bytes) -> dict:
    """``extract`` behind the one failure contract every material entry point shares.

    Bytes that no parser can read come back as the bounded ``status=error`` note, so the
    upload worker and ``workspace.read`` never disagree and an unreadable file never
    reaches the RPC layer as an unmapped failure. A limit rejection propagates, because
    a deliberate refusal stays an INVALID_PARAMS receipt with its own reason.
    """
    try:
        return extract(name, data)
    except MaterialLimitError:
        raise
    except Exception as error:
        if not _reported_by_parsers(error):
            # Both hosts receive the same fixed diagnostic category without material
            # names, parser messages or other user data.
            category = next((kind.__name__ for kind in _DIAGNOSTIC_TYPES if isinstance(error, kind)),
                            "UnexpectedError")
            print(f"mirally material parse unexpected: {category}",
                  file=sys.stderr, flush=True)
        return parse_failure(error)


def main() -> int:
    for stream in (sys.stdin, sys.stdout):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8")
    request = json.loads(sys.stdin.read(12_000_000))
    try:
        # Payload decoding sits outside the parser boundary, so a broken base64 body or
        # a limit rejection is reported here with the same bounded note.
        result = parse_material(request["name"], base64.b64decode(request["data"], validate=True))
    except Exception as error:
        result = parse_failure(error)
    print(json.dumps(result, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
