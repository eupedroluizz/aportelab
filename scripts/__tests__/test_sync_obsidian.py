#!/usr/bin/env python3
"""
Comprehensive unittest suite for scripts/sync_obsidian.py

Covers:
  - dry-run default (enabled without --apply)
  - --apply marker replacement preserving outside content & HTML markers (idempotent)
  - BackupEnvelope v3 real structure + direct PortfolioState fallback
  - PiggyBank balance calculation for INVESTMENT_CASH (cashLedger) and PERSONAL_GOAL (piggyBankEntries)
  - R$ escaping for Obsidian MathJax safety
  - path traversal jail rejection (existing and non-existing vault dir)
  - missing markers handling
  - --zen mode zero-leakage of absolute monetary values
"""

import hashlib
import json
import shutil
import subprocess
import sys
import tempfile
import unittest
from decimal import Decimal
from pathlib import Path

from scripts.sync_obsidian import (
    compute_asset_qty,
    compute_piggy_bank_balance,
    escape_r_for_obsidian,
    extract_assets,
    extract_custody_pools,
    extract_goals,
    extract_piggy_banks,
    extract_portfolio_name,
    format_crypto_qty,
    generate_markdown,
    load_backup,
    replace_marker_block,
    resolve_and_check,
)


def compute_canonical_sha256(payload: dict) -> str:
    """Compute real SHA-256 over canonical (sorted-key, compact UTF-8) JSON."""
    raw = json.dumps(
        payload,
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=False,
    ).encode("utf-8")
    return hashlib.sha256(raw).hexdigest()


def write_envelope_backup(tmp_dir: Path, schema_version: int, state: dict) -> Path:
    """Write a canonical BackupEnvelope JSON matching src/lib/storage/backup.ts."""
    envelope = {
        "schemaVersion": schema_version,
        "app": "aportelab",
        "exportedAt": "2026-12-27T10:00:00Z",
        "checksumSha256": compute_canonical_sha256(state),
        "payload": state,
    }
    path = tmp_dir / f"backup-v{schema_version}.json"
    path.write_text(json.dumps(envelope, ensure_ascii=False, indent=2), encoding="utf-8")
    return path


def make_realistic_v3_envelope() -> dict:
    """Build a realistic BackupEnvelope v3 matching AporteLab's real contract."""
    payload = {
        "portfolio": {
            "id": "demo-portfolio",
            "name": "Carteira Demo Envelope v3",
            "goalMode": "percentage",
            "toleranceBandPct": "3",
            "currency": "BRL",
        },
        "assets": [
            {
                "id": "asset-bank4",
                "ticker": "BANK4",
                "name": "Banco Demo S.A.",
                "status": "portfolio",
                "targetWeightPct": "40",
                "currentPrice": "R$ 12.50",
                "marketValue": "R$ 1250.00",
            }
        ],
        "orders": [
            {
                "id": "ord-1",
                "assetId": "asset-bank4",
                "date": "2026-01-12",
                "side": "BUY",
                "qty": "100",
                "unitPrice": "12.50",
                "fees": "0.00",
            },
            {
                "id": "ord-2",
                "assetId": "asset-bank4",
                "date": "2026-02-10",
                "side": "SUBSCRIPTION",
                "qty": "20",
                "unitPrice": "12.00",
                "fees": "0.00",
            },
            {
                "id": "ord-3",
                "assetId": "asset-bank4",
                "date": "2026-03-05",
                "side": "SELL",
                "qty": "15",
                "unitPrice": "13.00",
                "fees": "0.00",
            },
        ],
        "cashLedger": [
            {
                "id": "cash-1",
                "date": "2026-01-10",
                "type": "DEPOSIT",
                "amount": "1000.00",
            },
            {
                "id": "cash-2",
                "date": "2026-01-12",
                "type": "BUY_DEBIT",
                "amount": "250.00",
                "piggyBankId": "default-investment-cash",
            },
        ],
        "customGoals": [
            {
                "id": "goal-1",
                "title": "Marco Patrimonial Demo",
                "type": "TOTAL_EQUITY",
                "targetAmount": "50000.00",
                "targetDate": "2028-12-31",
            }
        ],
        "piggyBanks": [
            {
                "id": "default-investment-cash",
                "name": "Saldo p/ Aporte",
                "scope": "INVESTMENT_CASH",
                "category": "INVESTMENT_RESERVE",
                "isDefaultInvestmentCash": True,
                "custodyPoolId": "pool-cdi",
            },
            {
                "id": "pb-emergency",
                "name": "Reserva de Emergência",
                "scope": "PERSONAL_GOAL",
                "category": "EMERGENCY_BUFFER",
                "custodyPoolId": "pool-cdi",
                "targetAmount": "4000.00",
                "yieldRateCdiPct": "120",
            },
            {
                "id": "pb-archived",
                "name": "Cofrinho Arquivado",
                "scope": "PERSONAL_GOAL",
                "category": "PERSONAL_OBJECTIVE",
                "custodyPoolId": "pool-cdi",
                "archived": True,
            },
        ],
        "custodyPools": [
            {
                "id": "pool-cdi",
                "name": "Cofre Promocional 120% CDI",
                "institution": "Banco Demo",
                "yieldRateCdiPct": "120",
                "promoEndDate": "2027-06-30",
                "lastReportedRealBalance": "2875.50",
                "allocatedYieldTotal": "50.00",
                "status": "ACTIVE",
            }
        ],
        "piggyBankEntries": [
            {
                "id": "pbe-1",
                "piggyBankId": "pb-emergency",
                "date": "2026-02-01",
                "type": "DEPOSIT",
                "amount": "2000.00",
            },
            {
                "id": "pbe-2",
                "piggyBankId": "pb-emergency",
                "date": "2026-03-01",
                "type": "YIELD_CREDIT",
                "amount": "150.00",
            },
            {
                "id": "pbe-3",
                "piggyBankId": "pb-emergency",
                "date": "2026-04-01",
                "type": "WITHDRAWAL",
                "amount": "150.00",
            },
        ],
    }
    return {
        "schemaVersion": 3,
        "app": "aportelab",
        "exportedAt": "2026-12-27T10:00:00Z",
        "checksumSha256": compute_canonical_sha256(payload),
        "payload": payload,
    }


class TestSyncObsidian(unittest.TestCase):
    """Unit tests for sync_obsidian.py functions."""

    def setUp(self):
        self.tmp_dir = Path(tempfile.mkdtemp(prefix="aportelab_test_"))

    def tearDown(self):
        shutil.rmtree(self.tmp_dir, ignore_errors=True)

    # --- Tests for load_backup & extractors ---

    def test_load_backup_envelope_v1_v2_v3_v4(self):
        for version in (1, 2, 3, 4):
            backup = write_envelope_backup(
                self.tmp_dir,
                version,
                {"portfolio": {"name": f"Carteira v{version}"}, "assets": [{"ticker": "BANK4"}]},
            )
            loaded = load_backup(backup)
            self.assertEqual(loaded["schemaVersion"], version)
            self.assertEqual(extract_portfolio_name(loaded), f"Carteira v{version}")
            self.assertEqual(len(extract_assets(loaded)), 1)

    def test_load_backup_direct_portfolio_state(self):
        direct = {
            "schemaVersion": 3,
            "portfolio": {"name": "Direct State"},
            "assets": [{"ticker": "FIIP11"}],
            "goals": [{"name": "Fallback Goal", "targetAmount": "1000.00"}],
        }
        path = self.tmp_dir / "direct.json"
        path.write_text(json.dumps(direct), encoding="utf-8")
        loaded = load_backup(path)
        self.assertEqual(extract_portfolio_name(loaded), "Direct State")
        self.assertEqual(len(extract_goals(loaded)), 1)

    def test_load_backup_invalid_schema_exits(self):
        backup = write_envelope_backup(self.tmp_dir, 99, {"assets": []})
        with self.assertRaises(SystemExit) as ctx:
            load_backup(backup)
        self.assertEqual(ctx.exception.code, 1)

    def test_load_backup_tampered_checksum_exits(self):
        for version in (1, 2, 3):
            backup = write_envelope_backup(
                self.tmp_dir,
                version,
                {"portfolio": {"name": f"Carteira v{version}"}, "assets": []},
            )
            tampered = json.loads(backup.read_text(encoding="utf-8"))
            tampered["payload"]["portfolio"]["name"] = "Adulterada"
            backup.write_text(json.dumps(tampered, ensure_ascii=False), encoding="utf-8")
            with self.assertRaises(SystemExit) as ctx:
                load_backup(backup)
            self.assertEqual(ctx.exception.code, 1)

    def test_load_backup_missing_checksum_in_envelope_exits(self):
        envelope = {
            "schemaVersion": 3,
            "app": "aportelab",
            "exportedAt": "2026-12-27T10:00:00Z",
            "payload": {"portfolio": {"name": "Sem Checksum"}},
        }
        path = self.tmp_dir / "missing-checksum.json"
        path.write_text(json.dumps(envelope), encoding="utf-8")
        with self.assertRaises(SystemExit) as ctx:
            load_backup(path)
        self.assertEqual(ctx.exception.code, 1)

    def test_realistic_v3_envelope_piggy_bank_balances_and_goals(self):
        envelope = make_realistic_v3_envelope()
        state = envelope["payload"]
        pbs = extract_piggy_banks(envelope)
        self.assertEqual(len(pbs), 3)
        self.assertEqual(len(extract_goals(envelope)), 1)
        self.assertEqual(len(extract_custody_pools(envelope)), 1)

        inv_pb = next(pb for pb in pbs if pb["scope"] == "INVESTMENT_CASH")
        per_pb = next(pb for pb in pbs if pb["id"] == "pb-emergency")

        # INVESTMENT_CASH: 1000.00 (no piggyBankId -> default) - 250.00 = 750.00
        self.assertEqual(compute_piggy_bank_balance(state, inv_pb), Decimal("750.00"))
        # PERSONAL_GOAL: 2000.00 + 150.00 - 150.00 = 2000.00 (from piggyBankEntries)
        self.assertEqual(compute_piggy_bank_balance(state, per_pb), Decimal("2000.00"))
        # Orders qty derivation: 100 (BUY) + 20 (SUBSCRIPTION) - 15 (SELL) = 105
        self.assertEqual(compute_asset_qty(state, state["assets"][0]), "105")

        md_full = generate_markdown(envelope, zen_mode=False)
        self.assertIn("Carteira Demo Envelope v3", md_full)
        self.assertIn("Marco Patrimonial Demo", md_full)
        self.assertIn("Quantidade: 105", md_full)
        # Only non-archived piggy banks counted (2 of 3)
        self.assertIn("**Cofrinhos cadastrados:** 2", md_full)
        self.assertIn("R$ 2000.00", md_full)
        self.assertIn("R$ 750.00", md_full)
        self.assertIn("50.00%", md_full)
        # CustodyPool virtualSum = 750.00 + 2000.00 = 2750.00 (both scopes!), real = 2875.50, unallocated = 125.50
        self.assertIn("Virtual: R$ 2750.00", md_full)
        self.assertIn("Real: R$ 2875.50", md_full)
        self.assertIn("Yield não alocado: R$ 125.50", md_full)

    # --- Tests for path jail ---

    def test_path_jail_normal_case(self):
        vault = self.tmp_dir / "vault"
        vault.mkdir(parents=True, exist_ok=True)
        note = vault / "sub" / "note.md"
        resolve_and_check(vault, note)

    def test_path_jail_nonexistent_vault_does_not_crash(self):
        vault = self.tmp_dir / "not_created_yet"
        note = vault / "note.md"
        resolve_and_check(vault, note)

        outside = self.tmp_dir / "outside.md"
        with self.assertRaises(SystemExit) as ctx:
            resolve_and_check(vault, outside)
        self.assertEqual(ctx.exception.code, 1)

    def test_path_jail_traversal_rejected(self):
        vault = self.tmp_dir / "vault"
        vault.mkdir(parents=True, exist_ok=True)
        outside = vault / ".." / "outside.md"
        with self.assertRaises(SystemExit) as ctx:
            resolve_and_check(vault, outside)
        self.assertEqual(ctx.exception.code, 1)

    # --- Tests for marker block replacement & idempotency ---

    def test_marker_block_replacement_preserves_markers_and_surrounding(self):
        content = (
            "<h1>Title</h1>\n"
            "<!-- APORTELAB:START -->\n"
            "Old\n"
            "<!-- APORTELAB:END -->\n"
            "<footer>Footer</footer>"
        )
        first_run = replace_marker_block(content, "Updated pack v1")
        self.assertIn("<h1>Title</h1>", first_run)
        self.assertIn("<footer>Footer</footer>", first_run)
        self.assertIn("<!-- APORTELAB:START -->", first_run)
        self.assertIn("<!-- APORTELAB:END -->", first_run)
        self.assertIn("Updated pack v1", first_run)

        # Idempotency: running a second time on the output must succeed cleanly
        second_run = replace_marker_block(first_run, "Updated pack v2")
        self.assertIn("<h1>Title</h1>", second_run)
        self.assertIn("<footer>Footer</footer>", second_run)
        self.assertIn("<!-- APORTELAB:START -->", second_run)
        self.assertIn("<!-- APORTELAB:END -->", second_run)
        self.assertIn("Updated pack v2", second_run)
        self.assertNotIn("Updated pack v1", second_run)

        # Running with the exact same block produces byte-identical output
        third_run = replace_marker_block(second_run, "Updated pack v2")
        self.assertEqual(second_run, third_run)

    def test_markers_missing_no_append_if_missing(self):
        content = "<p>No markers here</p>"
        with self.assertRaises(ValueError) as ctx:
            replace_marker_block(content, "New block")
        self.assertIn("Markers not found", str(ctx.exception))

    def test_markers_missing_append_if_missing(self):
        content = "<p>No markers here</p>"
        result = replace_marker_block(content, "New block", allow_missing=True)
        self.assertIn("New block", result)
        self.assertIn("<!-- APORTELAB:START -->", result)
        self.assertIn("<!-- APORTELAB:END -->", result)

    def test_markers_missing_end_only(self):
        content = "<!-- APORTELAB:START -->\nNo END marker\n"
        with self.assertRaises(ValueError):
            replace_marker_block(content, "New block")
        # Even with allow_missing=True, orphan START must raise ValueError
        with self.assertRaises(ValueError):
            replace_marker_block(content, "New block", allow_missing=True)

    def test_markers_reversed_end_before_start_rejected_even_with_allow_missing(self):
        content = "<!-- APORTELAB:END -->\n<!-- APORTELAB:START -->\nOrphan\n"
        with self.assertRaises(ValueError):
            replace_marker_block(content, "New block", allow_missing=True)

    def test_sanitize_aportalab_tag_on_all_free_text_fields(self):
        envelope = make_realistic_v3_envelope()
        state = envelope["payload"]
        state["portfolio"]["name"] = "Carteira <!-- APORTELAB:END --> Evil"
        state["assets"][0]["name"] = "Ativo <!-- APORTELAB:START --> X"
        state["customGoals"][0]["title"] = "Meta <!-- APORTELAB:END --> Y"
        state["custodyPools"][0]["institution"] = "Banco <!-- APORTELAB:START --> Z"
        md = generate_markdown(envelope, zen_mode=False)
        self.assertNotIn("<!-- APORTELAB:", md)
        self.assertIn("[sanitized-aportalab]", md)

    # --- Tests for R$ escaping ---

    def test_r_escape_standalone(self):
        self.assertEqual(escape_r_for_obsidian("O valor é R$ 100,00"), r"O valor é R\$ 100,00")

    def test_r_escape_already_escaped(self):
        self.assertEqual(escape_r_for_obsidian(r"R\$ 100,00"), r"R\$ 100,00")

    def test_r_escape_not_inside_latex(self):
        result = escape_r_for_obsidian("Valor: R$ 100 e $x^2$")
        self.assertIn(r"R\$", result)
        self.assertIn("$x^2$", result)

    # --- Tests for --zen mode zero-leakage ---

    def test_generate_markdown_zen_mode_zero_absolute_leakage(self):
        envelope = make_realistic_v3_envelope()
        md = generate_markdown(envelope, zen_mode=True)

        # Zero R$ and zero absolute monetary values / owned quantities
        self.assertNotIn("R$", md)
        self.assertNotIn("12.50", md)
        self.assertNotIn("1250.00", md)
        self.assertNotIn("50000.00", md)
        self.assertNotIn("4000.00", md)
        self.assertNotIn("2000.00", md)
        self.assertNotIn("750.00", md)
        self.assertNotIn("2750.00", md)
        self.assertNotIn("2875.50", md)
        self.assertNotIn("125.50", md)
        self.assertNotIn("Quantidade:", md)

        # CustodyPool must not duplicate Taxa CDI / Fim promocional in --zen
        pool_section = md.split("## Custody Pools", 1)[1]
        self.assertEqual(pool_section.count("Taxa CDI: 120%"), 1)
        self.assertEqual(pool_section.count("Fim promocional: 2027-06-30"), 1)

        # Relative percentages, counts, and % CDI rates are preserved
        self.assertIn("## Carteira", md)
        self.assertIn("Peso alvo: 40%", md)
        self.assertIn("Progresso: 50.00%", md)
        self.assertIn("Taxa CDI: 120%", md)
        self.assertIn("**Cofrinhos pessoais:** 1", md)
        self.assertIn("**Cofrinhos de caixa de investimentos:** 1", md)

    # --- Tests for v1.2b FIXED_INCOME / FUND assets (normal & --zen) ---

    def _make_v4_envelope_with_fi_and_fund(self) -> dict:
        payload = {
            "portfolio": {
                "id": "demo-portfolio",
                "name": "Carteira v1.2b",
                "goalMode": "percentage",
                "toleranceBandPct": "3",
                "currency": "BRL",
            },
            "assets": [
                {
                    "id": "asset-cdbdemo",
                    "ticker": "CDBDEMO",
                    "name": "CDB 100% CDI Demo",
                    "status": "portfolio",
                    "targetWeightPct": "10",
                    "assetClass": "FIXED_INCOME",
                    "fixedIncomeSpec": {
                        "subType": "CDB",
                        "indexer": "CDI",
                        "rateMode": "PCT_CDI",
                        "ratePct": "100",
                        "maturityDate": "2028-06-02",
                        "issueDate": "2025-06-02",
                        "issuer": "Banco Demo S.A.",
                        "liquidity": "DAILY",
                        "isTaxExempt": False,
                    },
                },
                {
                    "id": "asset-fimdemo",
                    "ticker": "FIMDEMO",
                    "name": "Fundo Multimercado Demo",
                    "status": "portfolio",
                    "targetWeightPct": "0",
                    "assetClass": "FUND",
                    "fundSpec": {
                        "cnpj": "00.000.000/0001-91",
                        "fundTaxRegime": "LONG_TERM",
                        "hasComeCotas": True,
                    },
                },
            ],
            "orders": [
                {
                    "id": "ord-1",
                    "assetId": "asset-cdbdemo",
                    "date": "2026-01-12",
                    "side": "BUY",
                    "qty": "50",
                    "unitPrice": "100.00",
                    "fees": "0.00",
                },
            ],
        }
        return {
            "schemaVersion": 4,
            "app": "aportelab",
            "exportedAt": "2026-12-28T10:00:00Z",
            "checksumSha256": compute_canonical_sha256(payload),
            "payload": payload,
        }

    def test_generate_markdown_fixed_income_normal_mode(self):
        envelope = self._make_v4_envelope_with_fi_and_fund()
        md = generate_markdown(envelope, zen_mode=False)
        self.assertIn("Subtipo: CDB", md)
        self.assertIn("Indexador/taxa: 100% CDI", md)
        self.assertIn("Vencimento: 2028-06-02", md)
        self.assertIn("Quantidade: 50", md)

    def test_generate_markdown_fund_normal_mode(self):
        envelope = self._make_v4_envelope_with_fi_and_fund()
        md = generate_markdown(envelope, zen_mode=False)
        # CNPJ must be masked, never full
        self.assertIn("CNPJ: 00.***.***/****-91", md)
        self.assertNotIn("00.000.000/0001-91", md)
        self.assertIn("Regime: Longo Prazo (LONG_TERM)", md)
        self.assertIn("Come-Cotas: Sim", md)

    def test_generate_markdown_fixed_income_zen_mode_no_monetary_leak(self):
        envelope = self._make_v4_envelope_with_fi_and_fund()
        md = generate_markdown(envelope, zen_mode=True)
        # FIXED_INCOME spec details are informational and safe in zen mode
        self.assertIn("Subtipo: CDB", md)
        self.assertIn("Indexador/taxa: 100% CDI", md)
        self.assertIn("Vencimento: 2028-06-02", md)
        # No absolute monetary values or owned quantities in zen mode
        self.assertNotIn("R$", md)
        self.assertNotIn("Quantidade:", md)
        self.assertNotIn("100.00", md)
        self.assertNotIn("50", md)

    def test_generate_markdown_fund_zen_mode_no_monetary_leak(self):
        envelope = self._make_v4_envelope_with_fi_and_fund()
        md = generate_markdown(envelope, zen_mode=True)
        # FUND spec details are informational and safe in zen mode
        self.assertIn("CNPJ: 00.***.***/****-91", md)
        self.assertNotIn("00.000.000", md)
        self.assertIn("Regime: Longo Prazo (LONG_TERM)", md)
        self.assertIn("Come-Cotas: Sim", md)
        self.assertNotIn("R$", md)
        self.assertNotIn("Quantidade:", md)

    # --- Tests for v1.2c CRYPTO / INTERNATIONAL assets (8dp, moeda/custódia, --zen) ---

    def _make_v4_envelope_with_crypto_and_international(self) -> dict:
        payload = {
            "portfolio": {
                "id": "demo-portfolio",
                "name": "Carteira v1.2c",
                "goalMode": "percentage",
                "toleranceBandPct": "3",
                "currency": "BRL",
            },
            "assets": [
                {
                    "id": "asset-btcdemo",
                    "ticker": "BTCDEMO",
                    "name": "Bitcoin Demo (Fictício)",
                    "status": "portfolio",
                    "targetWeightPct": "0",
                    "assetClass": "CRYPTO",
                    "currency": "BRL",
                    "custodyJurisdiction": "SELF_CUSTODY",
                    "currentPrice": "R$ 520000.00",
                    "marketValue": "R$ 1300.00",
                },
                {
                    "id": "asset-usademo",
                    "ticker": "USADEMO",
                    "name": "ETF S&P 500 Exterior Demo",
                    "status": "portfolio",
                    "targetWeightPct": "0",
                    "assetClass": "INTERNATIONAL",
                    "currency": "USD",
                    "custodyJurisdiction": "FOREIGN_EXCHANGE",
                    "currentPrice": "US$ 112.50",
                    "marketValue": "US$ 225.00",
                },
            ],
            "orders": [
                {
                    "id": "ord-btc",
                    "assetId": "asset-btcdemo",
                    "date": "2026-01-12",
                    "side": "BUY",
                    "qty": "0.00250000",
                    "unitPrice": "480000.00",
                    "fees": "0.00",
                },
                {
                    "id": "ord-usa",
                    "assetId": "asset-usademo",
                    "date": "2026-01-12",
                    "side": "BUY",
                    "qty": "2",
                    "unitPrice": "100.00",
                    "fees": "0.00",
                },
            ],
        }
        return {
            "schemaVersion": 4,
            "app": "aportelab",
            "exportedAt": "2026-12-29T10:00:00Z",
            "checksumSha256": compute_canonical_sha256(payload),
            "payload": payload,
        }

    def test_format_crypto_qty_up_to_8dp_no_trailing_zeros(self):
        self.assertEqual(format_crypto_qty("0.00250000"), "0.0025")
        self.assertEqual(format_crypto_qty("2.00000000"), "2")
        self.assertEqual(format_crypto_qty("0.123456789"), "0.12345679")
        self.assertEqual(format_crypto_qty("0.00000001"), "0.00000001")
        self.assertEqual(format_crypto_qty("1.50000000"), "1.5")

    def test_compute_asset_qty_crypto_8dp_from_orders_and_fallback(self):
        state = {
            "orders": [
                {
                    "id": "o1",
                    "assetId": "a1",
                    "date": "2026-01-12",
                    "side": "BUY",
                    "qty": "0.123456789",
                    "unitPrice": "100.00",
                    "fees": "0.00",
                }
            ]
        }
        crypto_asset = {"id": "a1", "ticker": "BTCDEMO", "assetClass": "CRYPTO"}
        self.assertEqual(compute_asset_qty(state, crypto_asset), "0.12345679")
        # Fallback path (no orders) also strips trailing zeros for CRYPTO
        self.assertEqual(
            compute_asset_qty({}, {"id": "a2", "assetClass": "CRYPTO", "qty": "0.00250000"}),
            "0.0025",
        )
        # Non-crypto fallback stays raw (existing contract preserved)
        self.assertEqual(
            compute_asset_qty({}, {"id": "a3", "assetClass": "STOCK", "qty": "105"}),
            "105",
        )

    def test_generate_markdown_crypto_and_international_currency_custody(self):
        envelope = self._make_v4_envelope_with_crypto_and_international()
        md = generate_markdown(envelope, zen_mode=False)
        self.assertIn("Quantidade: 0.0025", md)
        self.assertIn("Quantidade: 2", md)
        self.assertIn("Moeda: BRL", md)
        self.assertIn("Custódia: Autocustódia", md)
        self.assertIn("Moeda: USD", md)
        self.assertIn("Custódia: Corretora no Exterior", md)

    def test_generate_markdown_crypto_br_exchange_label(self):
        envelope = self._make_v4_envelope_with_crypto_and_international()
        envelope["payload"]["assets"][0]["custodyJurisdiction"] = "BR_EXCHANGE"
        md = generate_markdown(envelope, zen_mode=False)
        self.assertIn("Custódia: Corretora no Brasil", md)

    def test_generate_markdown_crypto_international_zen_no_monetary_leak(self):
        envelope = self._make_v4_envelope_with_crypto_and_international()
        md = generate_markdown(envelope, zen_mode=True)
        # Zero currency amounts, prices, values and sensitive quantities in zen
        self.assertNotIn("R$", md)
        self.assertNotIn("US$", md)
        self.assertNotIn("Quantidade:", md)
        self.assertNotIn("0.0025", md)
        self.assertNotIn("520000.00", md)
        self.assertNotIn("112.50", md)
        self.assertNotIn("1300.00", md)
        self.assertNotIn("225.00", md)
        # Classification metadata (currency code / custody venue) remains
        self.assertIn("Moeda: USD", md)
        self.assertIn("Custódia: Corretora no Exterior", md)
        self.assertIn("Custódia: Autocustódia", md)

    # --- Integration-style CLI tests ---

    def test_cli_dry_run_default_and_idempotent_apply(self):
        envelope = make_realistic_v3_envelope()
        backup = self.tmp_dir / "v3-envelope.json"
        backup.write_text(json.dumps(envelope, ensure_ascii=False, indent=2), encoding="utf-8")

        vault = self.tmp_dir / "vault"
        vault.mkdir(parents=True, exist_ok=True)
        note = vault / "note.md"
        note.write_text(
            "User header\n<!-- APORTELAB:START -->\nOld content\n<!-- APORTELAB:END -->\nUser footer\n",
            encoding="utf-8",
        )

        script_path = str(Path(__file__).resolve().parents[1] / "sync_obsidian.py")

        # 1. Dry-run default does NOT mutate note
        dry = subprocess.run(
            [sys.executable, script_path, "--backup", str(backup), "--vault", str(vault), "--note", str(note)],
            capture_output=True,
            text=True,
        )
        self.assertEqual(dry.returncode, 0, f"stderr={dry.stderr}")
        self.assertIn("Old content", note.read_text(encoding="utf-8"))

        # 2. First --apply writes escaped R\$ and preserves markers
        run1 = subprocess.run(
            [sys.executable, script_path, "--backup", str(backup), "--vault", str(vault), "--note", str(note), "--apply"],
            capture_output=True,
            text=True,
        )
        self.assertEqual(run1.returncode, 0, f"stderr={run1.stderr}")
        content1 = note.read_text(encoding="utf-8")
        self.assertIn("User header", content1)
        self.assertIn("User footer", content1)
        self.assertIn("<!-- APORTELAB:START -->", content1)
        self.assertIn("<!-- APORTELAB:END -->", content1)
        self.assertIn(r"R\$ 2000.00", content1)

        # 3. Second --apply in a row succeeds (idempotent markers!) with --zen
        run2 = subprocess.run(
            [sys.executable, script_path, "--backup", str(backup), "--vault", str(vault), "--note", str(note), "--zen", "--apply"],
            capture_output=True,
            text=True,
        )
        self.assertEqual(run2.returncode, 0, f"stderr={run2.stderr}")
        content2 = note.read_text(encoding="utf-8")
        self.assertIn("<!-- APORTELAB:START -->", content2)
        self.assertIn("<!-- APORTELAB:END -->", content2)
        self.assertNotIn("2000.00", content2)
        self.assertIn("Progresso: 50.00%", content2)


if __name__ == "__main__":
    unittest.main()
