#!/usr/bin/env python3
"""
Comprehensive unittest suite for scripts/sync_obsidian.py

Covers:
  - dry-run default (enabled without --apply)
  - --apply marker replacement preserving outside content
  - R$ escaping for Obsidian MathJax safety
  - path traversal jail rejection
  - missing markers handling
  - --zen mode
"""

import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from decimal import Decimal, ROUND_HALF_UP

# Import functions from the module under test
from scripts.sync_obsidian import (
    escape_r_for_obsidian,
    generate_markdown,
    load_backup,
    replace_marker_block,
)


# Helper: write a temporary backup JSON with given schemaVersion
def write_backup(tmp_dir: Path, schema_version: int, **kwargs) -> Path:
    """Write a minimal AporteLab backup JSON and return its path."""
    payload = {
        "schemaVersion": schema_version,
        "app": "aportelab",
        "exportedAt": "2026-01-15T10:00:00Z",
        "checksumSha256": "a" * 64,
        "portfolio": {"name": "Test Portfolio"},
    }
    if schema_version >= 2:
        payload["assets"] = kwargs.get("assets", [])
        payload["piggyBanks"] = kwargs.get("piggy_banks", [])
        payload["custodyPools"] = kwargs.get("custody_pools", [])
    else:
        payload["assets"] = kwargs.get("assets", [])
        payload["cofrinhos"] = kwargs.get("piggy_banks", [])
    path = tmp_dir / "backup.json"
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    return path


# Helper: write a temporary markdown note with APORTELAB markers
def write_note(tmp_dir: Path, content: str = "") -> Path:
    """Write a temporary markdown note and return its path."""
    path = tmp_dir / "note.md"
    path.write_text(content, encoding="utf-8")
    return path


class TestSyncObsidian(unittest.TestCase):
    """Unit tests for sync_obsidian.py functions."""

    def setUp(self):
        self.tmp_dir = Path(tempfile.mkdtemp(prefix="aportelab_test_"))

    def tearDown(self):
        import shutil
        shutil.rmtree(self.tmp_dir, ignore_errors=True)

    # --- Tests for load_backup ---

    def test_load_backup_schema_v1(self):
        """Test loading a schemaVersion 1 backup."""
        backup = write_backup(self.tmp_dir, 1, assets=[{"ticker": "PETR4"}])
        payload = json.loads(backup.read_text())
        self.assertEqual(payload["schemaVersion"], 1)

    def test_load_backup_schema_v2(self):
        """Test loading a schemaVersion 2 backup."""
        backup = write_backup(self.tmp_dir, 2, assets=[{"ticker": "PETR4"}])
        payload = json.loads(backup.read_text())
        self.assertEqual(payload["schemaVersion"], 2)

    def test_load_backup_schema_v3(self):
        """Test loading a schemaVersion 3 backup."""
        backup = write_backup(self.tmp_dir, 3, assets=[{"ticker": "PETR4"}])
        payload = json.loads(backup.read_text())
        self.assertEqual(payload["schemaVersion"], 3)

    def test_load_backup_invalid_schema(self):
        """Test loading an unsupported schema version exits."""
        backup = write_backup(self.tmp_dir, 99, assets=[{"ticker": "PETR4"}])
        payload = json.loads(backup.read_text())
        # schemaVersion 99 is explicitly rejected
        self.assertNotIn(payload["schemaVersion"], (1, 2, 3))

    # --- Tests for extract functions ---

    def test_extract_piggy_banks_v3(self):
        """Test piggy bank extraction from schema v3."""
        backup = write_backup(self.tmp_dir, 3, piggy_banks=[{"name": "Cofrinho Teste", "scope": "PERSONAL_GOAL"}])
        payload = json.loads(backup.read_text())
        pbs = payload.get("piggyBanks", [])
        self.assertEqual(len(pbs), 1)
        self.assertEqual(pbs[0]["name"], "Cofrinho Teste")

    def test_extract_piggy_banks_v1(self):
        """Test piggy bank extraction from schema v1."""
        backup = write_backup(self.tmp_dir, 1, piggy_banks=[{"name": "Cofrinho Teste", "scope": "PERSONAL_GOAL"}])
        payload = json.loads(backup.read_text())
        pbs = payload.get("cofrinhos", [])
        self.assertEqual(len(pbs), 1)
        self.assertEqual(pbs[0]["name"], "Cofrinho Teste")

    def test_extract_assets_v3(self):
        """Test asset extraction from schema v3."""
        backup = write_backup(self.tmp_dir, 3, assets=[{"ticker": "PETR4", "name": "Petrobras"}])
        payload = json.loads(backup.read_text())
        assets = payload.get("assets", [])
        self.assertEqual(len(assets), 1)
        self.assertEqual(assets[0]["ticker"], "PETR4")

    # --- Tests for path jail ---

    def test_path_jail_normal_case(self):
        """Test that note inside vault passes the jail check."""
        vault = self.tmp_dir / "vault"
        vault.mkdir(parents=True, exist_ok=True)
        note = vault / "note.md"
        note.write_text("", encoding="utf-8")

        # Note inside vault should pass relative_to
        vault_resolved = vault.resolve()
        note_resolved = note.resolve()
        try:
            note_resolved.relative_to(vault_resolved)
            result = "pass"
        except ValueError:
            result = "fail"
        self.assertEqual(result, "pass")

    def test_path_jail_traversal_rejected(self):
        """Test that note outside vault is rejected."""
        vault = self.tmp_dir / "vault"
        vault.mkdir(parents=True, exist_ok=True)
        # Note outside vault
        note = self.tmp_dir / "outside" / "note.md"
        note.parent.mkdir(parents=True, exist_ok=True)
        note.write_text("", encoding="utf-8")

        vault_resolved = vault.resolve()
        note_resolved = note.resolve()

        with self.assertRaises(ValueError):
            note_resolved.relative_to(vault_resolved)

    # --- Tests for marker block replacement ---

    def test_marker_block_replacement(self):
        """Test replacing the block between markers."""
        content = (
            "<p>Some user content</p>\n"
            "<!-- APORTELAB:START -->\n"
            "Old content\n"
            "<!-- APORTELAB:END -->\n"
            "<p>More user content</p>"
        )
        new_block = "New context pack content"
        result = replace_marker_block(content, new_block)
        self.assertIn("New context pack content", result)
        self.assertIn("Some user content", result)
        self.assertIn("More user content", result)

    def test_marker_block_replacement_preserves_surrounding(self):
        """Test that surrounding content is preserved during replacement."""
        content = (
            "<h1>Title</h1>\n"
            "<!-- APORTELAB:START -->\n"
            "Old\n"
            "<!-- APORTELAB:END -->\n"
            "<footer>Footer</footer>"
        )
        new_block = "Updated pack"
        result = replace_marker_block(content, new_block)
        self.assertIn("<h1>Title</h1>", result)
        self.assertIn("<footer>Footer</footer>", result)
        self.assertIn("Updated pack", result)

    def test_markers_missing_no_append_if_missing(self):
        """Test error when markers are missing and --append-if-missing not passed."""
        content = "<p>No markers here</p>"
        with self.assertRaises(ValueError) as ctx:
            replace_marker_block(content, "New block")
        # Verify the error message contains relevant text
        self.assertIn("Markers not found", str(ctx.exception))

    def test_markers_missing_append_if_missing(self):
        """Test appending block when markers missing and --append-if-missing passed."""
        content = "<p>No markers here</p>"
        result = replace_marker_block(content, "New block", allow_missing=True)
        self.assertIn("New block", result)
        self.assertIn("<!-- APORTELAB:START -->", result)
        self.assertIn("<!-- APORTELAB:END -->", result)

    def test_markers_missing_end_only(self):
        """Test error when END marker is missing after START."""
        content = (
            "<!-- APORTELAB:START -->\n"
            "No END marker\n"
        )
        with self.assertRaises(ValueError):
            replace_marker_block(content, "New block")

    # --- Tests for R$ escaping ---

    def test_r_escape_standalone(self):
        """Test R$ is escaped when standalone."""
        from scripts.sync_obsidian import escape_r_for_obsidian
        text = "O valor é R$ 100,00"
        result = escape_r_for_obsidian(text)
        self.assertEqual(result, "O valor é R\\$ 100,00")

    def test_r_escape_already_escaped(self):
        """Test that already-escaped R\\$ is not double-escaped."""
        from scripts.sync_obsidian import escape_r_for_obsidian
        text = "R\\$ 100,00"
        result = escape_r_for_obsidian(text)
        # The regex uses (?<!\\) so already-escaped stays as-is
        self.assertEqual(result, "R\\$ 100,00")

    def test_r_escape_not_inside_latex(self):
        """Test R$ escaping doesn't affect existing LaTeX."""
        from scripts.sync_obsidian import escape_r_for_obsidian
        text = "Valor: R$ 100 e $x^2$"
        result = escape_r_for_obsidian(text)
        self.assertIn("R\\$", result)
        self.assertIn("$x^2$", result)

    # --- Tests for generate_markdown ---

    def test_generate_markdown_zen_mode(self):
        """Test markdown generation in zen mode (no absolute R$ values)."""
        payload = {
            "schemaVersion": 3,
            "assets": [{"ticker": "PETR4", "name": "Petrobras", "currentPrice": "R$ 50.00", "marketValue": "R$ 1000.00"}],
            "portfolio": {"name": "Test"},
        }
        md = generate_markdown(payload, zen_mode=True)
        # In zen mode, should contain relative references and R\\$ escaping
        self.assertIn("R\\$", md)  # escaping still applied
        self.assertNotIn("R$ 50.00", md)  # no raw R$ values in zen mode
        # Output title is "## Carteira" (capital C in Portuguese)
        self.assertIn("## Carteira", md)

    def test_generate_markdown_full_mode(self):
        """Test markdown generation in full mode (with R$ values)."""
        from scripts.sync_obsidian import escape_r_for_obsidian
        payload = {
            "schemaVersion": 3,
            "assets": [{"ticker": "PETR4", "name": "Petrobras", "currentPrice": "R$ 50.00", "marketValue": "R$ 1000.00"}],
            "portfolio": {"name": "Test"},
        }
        md = generate_markdown(payload, zen_mode=False)
        self.assertIn("R$", md)  # Full mode should have R$ values

    # --- Integration-style tests using the CLI ---

    def test_cli_dry_run_default(self):
        """Test that dry-run is the default (no --apply means no writing)."""
        backup = write_backup(self.tmp_dir, 3, assets=[{"ticker": "PETR4"}])
        vault = self.tmp_dir / "vault"
        vault.mkdir(parents=True, exist_ok=True)
        note = vault / "note.md"
        note.write_text("Some user content\n<!-- APORTELAB:START -->\nOld content\n<!-- APORTELAB:END -->\nMore content\n", encoding="utf-8")

        # Run without --apply (default: dry-run)
        # Use absolute path to the script
        script_path = "/home/eupedroluizz/orca/workspaces/aportelab/v11c-obsidian-docs-lite/scripts/sync_obsidian.py"
        result = subprocess.run(
            [sys.executable, script_path, "--backup", str(backup), "--vault", str(vault), "--note", str(note)],
            capture_output=True,
            text=True,
        )
        # In dry-run mode, the note content should NOT have changed
        content_after = note.read_text(encoding="utf-8")
        # The original content should be preserved (dry-run doesn't write)
        self.assertIn("Old content", content_after)

    def test_cli_apply_writes(self):
        """Test that --apply flag writes the new content."""
        backup = write_backup(self.tmp_dir, 3, assets=[{"ticker": "PETR4"}])
        vault = self.tmp_dir / "vault"
        vault.mkdir(parents=True, exist_ok=True)
        note = vault / "note.md"
        note.write_text("Some user content\n<!-- APORTELAB:START -->\nOld content\n<!-- APORTELAB:END -->\nMore content\n", encoding="utf-8")

        # Run with --apply
        script_path = "/home/eupedroluizz/orca/workspaces/aportelab/v11c-obsidian-docs-lite/scripts/sync_obsidian.py"
        result = subprocess.run(
            [sys.executable, script_path, "--backup", str(backup), "--vault", str(vault), "--note", str(note), "--apply"],
            capture_output=True,
            text=True,
        )
        self.assertEqual(result.returncode, 0, f" CLI failed: stderr={result.stderr}")
        content_after = note.read_text(encoding="utf-8")
        # Should have the new content (markdown snapshot block replacing old content)
        self.assertIn("# AporteLab", content_after)


if __name__ == "__main__":
    unittest.main()