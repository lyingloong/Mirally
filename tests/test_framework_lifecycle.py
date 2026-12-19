"""Current-host ownership, worker defaults and portable launcher contracts."""
from __future__ import annotations

from pathlib import Path
import tempfile
import json
import sqlite3
import subprocess
import sys
import time
import unittest
from unittest.mock import patch

import yaml

from mirally.framework.service import FrameworkError, FrameworkService
from mirally.framework_workers import WorkerSupervisor
from mirally.framework_host import product_home, discover_node, read_startup_error, SCHEMA_STARTUP_MESSAGE


class RetiredHostOperationsTests(unittest.TestCase):
    def test_old_host_files_are_not_loaded_or_exposed(self):
        with tempfile.TemporaryDirectory(prefix="mirally retired host ") as directory:
            root = Path(directory)
            home = root / "home"
            framework = home / "framework"
            framework.mkdir(parents=True)
            retained = {
                framework / "migration-manifest.json": "private old manifest",
                framework / "legacy-history.json": "private old history index",
                root / "private-record.jsonl": "private old transcript",
            }
            for path, contents in retained.items():
                path.write_text(contents, encoding="utf-8")
            with FrameworkService(root, home) as service:
                for method in ("migration.status", "legacy.history", "legacy.history.read", "legacy.archive"):
                    with self.subTest(method=method), self.assertRaises(FrameworkError) as raised:
                        service.call(method)
                    self.assertEqual(raised.exception.code, "METHOD_NOT_FOUND")
            for path, contents in retained.items():
                self.assertEqual(path.read_text(encoding="utf-8"), contents)


class WorkerAndLauncherTests(unittest.TestCase):
    def test_startup_error_report_is_one_shot_and_validated(self):
        with tempfile.TemporaryDirectory() as directory:
            report = Path(directory) / "startup-error.json"
            self.assertIsNone(read_startup_error(report))
            for payload, expected in (
                ({"code": "SCHEMA_VERSION", "message": "unsupported product database schema"}, SCHEMA_STARTUP_MESSAGE),
                ({"code": "SCHEMA_VERSION"}, None),
                ({"code": "OTHER", "message": "technical"}, None),
                ([], None),
            ):
                with self.subTest(payload=payload):
                    report.write_text(json.dumps(payload), encoding="utf-8")
                    self.assertEqual(read_startup_error(report), expected)
                    self.assertFalse(report.exists())
            report.write_text("bad JSON", encoding="utf-8")
            self.assertIsNone(read_startup_error(report))
            self.assertFalse(report.exists())
            self.assertIn("--home", SCHEMA_STARTUP_MESSAGE)

    def test_real_headless_rejects_future_schema_with_actionable_message(self):
        root = Path(__file__).resolve().parents[1]
        if not (root / "kernel/dsh/packages/core/agent/lib/index.js").is_file() or not (root / "frontend/control-ui/dist/.mirally-build.json").is_file():
            self.skipTest("requires prepared Mirally kernel and frontend")
        with tempfile.TemporaryDirectory(prefix="mirally-future-schema-") as directory:
            home = Path(directory)
            database = home / "framework/product.sqlite3"
            database.parent.mkdir()
            connection = sqlite3.connect(database)
            try:
                connection.execute("PRAGMA user_version=999")
            finally:
                connection.close()
            before = database.read_bytes()
            result = subprocess.run([sys.executable, "-X", "utf8", "-m", "mirally", "--headless",
                                     "--test-mode", "--home", str(home)], cwd=root, capture_output=True,
                                    text=True, encoding="utf-8", timeout=100)
            self.assertNotEqual(result.returncode, 0)
            self.assertEqual(result.stderr.strip(), SCHEMA_STARTUP_MESSAGE)
            self.assertEqual(database.read_bytes(), before)
            self.assertIn("SCHEMA_VERSION", (home / "logs/host.log").read_text(encoding="utf-8"))

    def test_profiles_are_owned_and_never_select_machine_legacy_defaults(self):
        with tempfile.TemporaryDirectory(prefix="mirally paths 中文 ") as directory:
            home = Path(directory) / "product home"
            supervisor = WorkerSupervisor(Path(directory), home)
            try:
                activity, memory = supervisor._profiles({"memory_enabled": True})
                a = yaml.safe_load(activity.read_text(encoding="utf-8"))
                m = yaml.safe_load(memory.read_text(encoding="utf-8"))
                self.assertFalse(a["enabled"])
                self.assertFalse(m["semantics"]["enabled"])
                self.assertEqual(Path(m["database_path"]), (home / "memory/memory.sqlite3").resolve())
                self.assertEqual(Path(m["projection_database_path"]), (home / "memory/activity-projection.sqlite3").resolve())
                self.assertNotEqual(m["projection_database_path"], a["storage"]["knowledge_database_path"])
                supervisor.update({"memory_enabled": False, "activity_enabled": False})
                deadline = time.monotonic() + 5
                while supervisor.status()["settings_pending"] and time.monotonic() < deadline: time.sleep(.02)
                self.assertEqual(supervisor.status()["activity"]["state"], "disabled")
                self.assertIsNone(supervisor._activity)
            finally:
                supervisor.close()

    def test_real_memory_owner_can_start_and_stop_without_model_or_capture(self):
        with tempfile.TemporaryDirectory(prefix="mirally owner ") as directory:
            home = Path(directory) / "home"
            supervisor = WorkerSupervisor(Path(directory), home)
            try:
                supervisor.update({"memory_enabled": True, "activity_enabled": False, "background_enabled": False})
                deadline = time.monotonic() + 10
                while (supervisor.status()["settings_pending"] or not (home / "memory/memory.sqlite3").is_file()) and time.monotonic() < deadline: time.sleep(.03)
                self.assertFalse(supervisor.status()["settings_pending"], supervisor.status())
                self.assertTrue((home / "memory/memory.sqlite3").is_file())
                self.assertIsNone(supervisor._activity)
            finally:
                supervisor.close()

    def test_home_override_is_portable(self):
        with tempfile.TemporaryDirectory(prefix="mirally 中文 ") as directory:
            with patch.dict("os.environ", {"MIRALLY_HOME": str(Path(directory) / "home")}) :
                self.assertEqual(product_home(), (Path(directory) / "home").resolve())

    def test_explicit_missing_node_has_actionable_error(self):
        with tempfile.TemporaryDirectory() as directory:
            with self.assertRaisesRegex(RuntimeError, "does not exist"):
                discover_node(Path(directory), str(Path(directory) / "missing.exe"))


if __name__ == "__main__":
    unittest.main()
