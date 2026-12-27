#!/usr/bin/env python3
r"""
AporteLab Obsidian Sync Script

Generic Python 3 stdlib-only CLI that reads an AporteLab backup JSON
and updates a target Markdown note inside a configured vault root.

Features:
  - Supports schemaVersion 1, 2, or 3 (both BackupEnvelope and direct PortfolioState)
  - Path jail security (--note must be inside --vault)
  - HTML marker replacement (APORTELAB:START/END preserved idempotently)
  - LaTeX / Obsidian MathJax safety (R$ -> R\$ escaping)
  - --dry-run enabled by default; --apply required to write
  - --zen mode (relative percentages/counts only, zero absolute R$ values)
"""

import argparse
import datetime
import json
import os
import re
import sys
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import hashlib


DEFAULT_INVESTMENT_CASH_ID = "default-investment-cash"


# ---------------------------------------------------------------------------
# Helper: Decimal rounding (precision 20, ROUND_HALF_UP) – matches project
# ---------------------------------------------------------------------------
def round2(value: Decimal) -> str:
    """Round a Decimal to 2 decimal places using ROUND_HALF_UP."""
    return str(value.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))


def round20(value: Decimal) -> str:
    """Round a Decimal to 20 decimal places using ROUND_HALF_UP."""
    return str(value.quantize(Decimal("1e-20"), rounding=ROUND_HALF_UP))


def _to_decimal(value: Any) -> Decimal:
    """Safely parse a string/number into Decimal, defaulting to 0."""
    if value is None or value == "":
        return Decimal("0")
    try:
        return Decimal(str(value))
    except Exception:
        return Decimal("0")


def _unwrap_state(data: Dict[str, Any]) -> Dict[str, Any]:
    """Return the inner PortfolioState dict whether `data` is a BackupEnvelope or direct state."""
    inner = data.get("payload")
    if isinstance(inner, dict):
        return inner
    return data


# ---------------------------------------------------------------------------
# Schema-aware portfolio loader
# ---------------------------------------------------------------------------
def load_backup(path: Path) -> Dict[str, Any]:
    """Load and validate an AporteLab backup JSON (schemaVersion 1, 2, or 3).

    Supports both the canonical BackupEnvelope (`{ schemaVersion, app, exportedAt,
    checksumSha256, payload: PortfolioState }`) and a direct PortfolioState dict.
    Returns the decoded JSON dict.
    Raises SystemExit on invalid format or unsupported schema version.
    """
    try:
        raw = path.read_text(encoding="utf-8")
    except FileNotFoundError:
        print(f"Erro: Backup file not found: {path}", file=sys.stderr)
        sys.exit(1)
    except Exception as e:
        print(f"Erro reading backup file: {e}", file=sys.stderr)
        sys.exit(1)

    try:
        data = json.loads(raw)
    except json.JSONDecodeError as e:
        print(f"Erro: Invalid JSON in backup file: {e}", file=sys.stderr)
        sys.exit(1)

    if not isinstance(data, dict):
        print("Erro: Backup payload must be a JSON object.", file=sys.stderr)
        sys.exit(1)

    schema_version = data.get("schemaVersion", 1)
    if isinstance(schema_version, bool):
        print(
            "Erro: schemaVersion cannot be a boolean.",
            file=sys.stderr,
        )
        sys.exit(1)
    if schema_version not in (1, 2, 3):
        print(
            f"Erro: Unsupported schemaVersion {schema_version}. "
            "Supported versions: 1, 2, 3.",
            file=sys.stderr,
        )
        sys.exit(1)

    # Validate checksumSha256 only for BackupEnvelope format (has app/exportedAt fields)
    # Direct PortfolioState without envelope fields should not require checksum
    is_envelope = (
        isinstance(data.get("checksumSha256"), str)
        and isinstance(data.get("app"), str)
        and isinstance(data.get("exportedAt"), str)
    )
    if schema_version == 3 and is_envelope:
        checksum = data.get("checksumSha256")
        if not checksum:
            print(
                "Erro: checksumSha256 is required for schema version 3.",
                file=sys.stderr,
            )
            sys.exit(1)
        if not isinstance(checksum, str) or len(checksum) != 64 or not all(c in '0123456789abcdef' for c in checksum.lower()):
            print(
                "Erro: checksumSha256 must be a 64-character hexadecimal string.",
                file=sys.stderr,
            )
            sys.exit(1)

    return data


# ---------------------------------------------------------------------------
# PiggyBank / CustodyPool extraction (generic, no personal data)
# ---------------------------------------------------------------------------
def extract_piggy_banks(data: Dict[str, Any]) -> List[Dict[str, Any]]:
    """Extract piggy banks from BackupEnvelope or PortfolioState."""
    state = _unwrap_state(data)
    pbs = state.get("piggyBanks") or state.get("cofrinhos") or []
    return pbs if isinstance(pbs, list) else []


def extract_custody_pools(data: Dict[str, Any]) -> List[Dict[str, Any]]:
    """Extract custody pools from BackupEnvelope or PortfolioState."""
    state = _unwrap_state(data)
    pools = state.get("custodyPools") or []
    return pools if isinstance(pools, list) else []


def extract_assets(data: Dict[str, Any]) -> List[Dict[str, Any]]:
    """Extract assets from BackupEnvelope or PortfolioState."""
    state = _unwrap_state(data)
    assets = state.get("assets") or []
    return assets if isinstance(assets, list) else []


def extract_portfolio_name(data: Dict[str, Any]) -> str:
    """Extract portfolio name from BackupEnvelope or PortfolioState."""
    state = _unwrap_state(data)
    portfolio = state.get("portfolio")
    if isinstance(portfolio, dict) and portfolio.get("name"):
        return str(portfolio["name"])
    if state.get("name"):
        return str(state["name"])
    return "Minha Carteira"


def extract_goals(data: Dict[str, Any]) -> List[Dict[str, Any]]:
    """Extract goals from BackupEnvelope or PortfolioState (`customGoals` with fallback to `goals`)."""
    state = _unwrap_state(data)
    goals = state.get("customGoals")
    if isinstance(goals, list):
        return goals
    fallback = state.get("goals")
    return fallback if isinstance(fallback, list) else []


def compute_piggy_bank_balance(state: Dict[str, Any], pb: Dict[str, Any]) -> Decimal:
    """Compute exact Decimal balance for a piggy bank respecting PiggyBankScope isolation."""
    pb_id = pb.get("id")
    pb_scope = pb.get("scope", "PERSONAL_GOAL")
    is_default_inv = pb_id == DEFAULT_INVESTMENT_CASH_ID or pb.get("isDefaultInvestmentCash") is True
    balance = Decimal("0")

    if pb_scope == "INVESTMENT_CASH":
        for entry in state.get("cashLedger") or []:
            if not isinstance(entry, dict):
                continue
            entry_pb_id = entry.get("piggyBankId")
            matches = (entry_pb_id == pb_id) or (not entry_pb_id and is_default_inv)
            if not matches:
                continue
            etype = entry.get("type", "")
            amount = _to_decimal(entry.get("amount"))
            if etype in ("DEPOSIT", "DIVIDEND_CREDIT", "SELL_CREDIT"):
                balance += amount
            elif etype in ("BUY_DEBIT", "WITHDRAWAL"):
                balance -= amount
        return balance

    # PERSONAL_GOAL: strictly isolated in piggyBankEntries
    for entry in state.get("piggyBankEntries") or []:
        if not isinstance(entry, dict):
            continue
        if entry.get("piggyBankId") != pb_id:
            continue
        etype = entry.get("type", "")
        amount = _to_decimal(entry.get("amount"))
        if etype in ("DEPOSIT", "TRANSFER_IN", "YIELD_CREDIT", "REIMBURSEMENT"):
            balance += amount
        elif etype in ("WITHDRAWAL", "TRANSFER_OUT"):
            balance -= amount
    return balance


# ---------------------------------------------------------------------------
# Path jail security
# ---------------------------------------------------------------------------
def resolve_and_check(vault_path: Path, note_path: Path) -> None:
    """Resolve vault and note paths, reject note if outside vault."""
    vault_resolved = vault_path.resolve()
    note_resolved = note_path.resolve()

    if not note_resolved.is_relative_to(vault_resolved):
        print(
            f"Erro de segurança: --note '{note_path}' "
            f"está fora do --vault '{vault_path}'. "
            "Recusando escrita para evitar traversal.",
            file=sys.stderr,
        )
        sys.exit(1)


# ---------------------------------------------------------------------------
# HTML marker handling
# ---------------------------------------------------------------------------
def read_note(note_path: Path) -> str:
    """Read the full content of the markdown note."""
    try:
        return note_path.read_text(encoding="utf-8")
    except FileNotFoundError:
        return ""


def find_marker_block(content: str) -> Optional[Tuple[int, int]]:
    """Find the start and end positions of the APORTELAB marker block.

    Returns (start_idx, end_idx) pointing to the content between markers,
    or None if markers are not found.
    """
    start_marker = "<!-- APORTELAB:START -->"
    end_marker = "<!-- APORTELAB:END -->"

    start_idx = content.find(start_marker)
    if start_idx == -1:
        return None
    end_idx = content.find(end_marker, start_idx + len(start_marker))
    if end_idx == -1:
        return None
    content_start = start_idx + len(start_marker)
    return (content_start, end_idx)


def replace_marker_block(
    content: str,
    new_block: str,
    allow_missing: bool = False,
) -> str:
    """Replace the block between APORTELAB:START and APORTELAB:END markers,
    preserving both HTML markers so repeated runs remain idempotent.

    If allow_missing is True and markers are not found, append new block at end.
    If allow_missing is False and markers are not found, raise ValueError.
    
    However, an orphan <!-- APORTELAB:START --> without a matching END marker
    is always rejected, even when allow_missing is True.
    """
    start_marker = "<!-- APORTELAB:START -->"
    end_marker = "<!-- APORTELAB:END -->"

    # Check for orphan START marker (START without END) - always reject
    start_idx = content.find(start_marker)
    end_idx = content.find(end_marker)
    if start_idx >= 0 and end_idx < 0:
        raise ValueError(
            "Markers not found: orphan <!-- APORTELAB:START --> without "
            "<!-- APORTELAB:END -->. "
            "Use --append-if-missing only when both markers are present or "
            "the note has no markers at all."
        )

    start_idx = content.find(start_marker)
    if start_idx == -1:
        if allow_missing:
            prefix = content.rstrip("\n")
            sep = "\n" if prefix else ""
            return prefix + sep + start_marker + "\n" + new_block + "\n" + end_marker + "\n"
        raise ValueError(
            "Markers not found: <!-- APORTELAB:START --> and/or "
            "<!-- APORTELAB:END --> missing from the note."
        )

    end_idx = content.find(end_marker, start_idx + len(start_marker))
    if end_idx == -1:
        if allow_missing:
            prefix = content.rstrip("\n")
            sep = "\n" if prefix else ""
            return prefix + sep + start_marker + "\n" + new_block + "\n" + end_marker + "\n"
        raise ValueError(
            "Markers not found: <!-- APORTELAB:END --> missing after "
            "<!-- APORTELAB:START -->."
        )

    content_before = content[:start_idx]
    content_after = content[end_idx + len(end_marker):]
    return content_before + start_marker + "\n" + new_block + "\n" + end_marker + content_after


# ---------------------------------------------------------------------------
# LaTeX / Obsidian MathJax safety: escape R$ so Obsidian doesn't misparse
# ---------------------------------------------------------------------------
def escape_r_for_obsidian(text: str) -> str:
    """Escape standalone 'R$' as 'R\\$' for Obsidian MathJax safety.

    Obsidian may interpret two consecutive 'R$' on the same line as an
    inline LaTeX block. We replace 'R$' with 'R\\$' (backslash-escaped)
    when not already preceded by a backslash.
    """
    return re.sub(r"(?<!\\)R\$", r"R\\$", text)


def sanitize_aportalab_tag(text: str) -> str:
    """Sanitize <!-- APORTELAB: ... --> tags in user-controlled names.

    Replaces <!-- APORTELAB: with a safe placeholder to prevent marker conflicts.
    """
    return text.replace("<!-- APORTELAB:", "[sanitized-aportalab]")


# ---------------------------------------------------------------------------
# Markdown generation from payload (generic, no personal names/paths)
# ---------------------------------------------------------------------------
def generate_markdown(
    data: Dict[str, Any],
    zen_mode: bool = False,
    include_piggy_banks: bool = True,
    include_assets: bool = True,
    include_goals: bool = True,
    include_custody_pools: bool = True,
) -> str:
    """Generate a markdown string from an AporteLab BackupEnvelope or PortfolioState.

    In zen_mode: ZERO absolute monetary values or owned quantities are emitted;
    only relative percentages, counts, dates, and % CDI rates are included.
    """
    sb = data.get("schemaVersion", 1)
    state = _unwrap_state(data)
    lines: List[str] = []

    portfolio_name = extract_portfolio_name(data)
    assets = extract_assets(data)
    goals = extract_goals(data)
    piggy_banks = extract_piggy_banks(data)
    custody_pools = extract_custody_pools(data)

    # Synthesize default INVESTMENT_CASH piggy bank for v1/v2 backups using cashLedger
    if sb in (1, 2) and not any(pb.get("id") == "default-investment-cash" or pb.get("isDefaultInvestmentCash") for pb in piggy_banks):
        inv_cash_name = "Saldo p/ Aporte"
        inv_cash_balance = Decimal("0")
        for entry in state.get("cashLedger") or []:
            if not isinstance(entry, dict):
                continue
            etype = entry.get("type", "")
            amount = _to_decimal(entry.get("amount"))
            if etype in ("DEPOSIT", "DIVIDEND_CREDIT", "SELL_CREDIT"):
                inv_cash_balance += amount
            elif etype in ("BUY_DEBIT", "WITHDRAWAL"):
                inv_cash_balance -= amount
        # Add synthetic INVESTMENT_CASH piggy bank
        piggy_banks.insert(0, {
            "id": "default-investment-cash",
            "name": inv_cash_name,
            "scope": "INVESTMENT_CASH",
            "category": "INVESTMENT_RESERVE",
            "isDefaultInvestmentCash": True,
            "targetAmount": None,
            "yieldRateCdiPct": None,
        })

    lines.append("# AporteLab — Snapshot de Patrimônio")
    lines.append("")
    lines.append(f"**Schema version:** {sb}")
    lines.append(f"**Modo:** {'Zen (relativo)' if zen_mode else 'Completo'}")
    lines.append(f"**Gerado em:** {datetime.datetime.now().strftime('%Y-%m-%d %H:%M:%S')}")
    lines.append("")

    lines.append("## Carteira")
    lines.append("")
    lines.append(f"- **Nome:** {portfolio_name}")
    lines.append(f"- **Ativos cadastrados:** {len(assets)}")
    lines.append(f"- **Cofrinhos cadastrados:** {len(piggy_banks)}")
    lines.append("")

    if include_assets and assets:
        lines.append("### Ativos")
        lines.append("")
        for asset in assets:
            ticker = asset.get("ticker", "")
            name = asset.get("name", "")
            status = asset.get("status", "portfolio")
            target_weight = asset.get("targetWeightPct", "")

            lines.append(f"- **{ticker}** {name or ''}".strip())
            lines.append(f"  - Status: {status}")
            if target_weight != "":
                lines.append(f"  - Peso alvo: {target_weight}%")

            if not zen_mode:
                current_price = asset.get("currentPrice", "")
                market_value = asset.get("marketValue", "")
                qty = asset.get("qty")
                if current_price:
                    lines.append(f"  - Preço: {current_price}")
                if market_value:
                    lines.append(f"  - Valor de mercado: {market_value}")
                if qty is not None:
                    lines.append(f"  - Quantidade: {qty}")
        lines.append("")

    if include_goals and goals:
        lines.append("### Metas")
        lines.append("")
        for goal in goals:
            gname = goal.get("title") or goal.get("name") or "Meta"
            gtype = goal.get("type") or goal.get("basis") or ""
            gtarget = goal.get("targetAmount", "")
            gdate = goal.get("targetDate", "")
            lines.append(f"- **{gname}**")
            if gtype:
                lines.append(f"  - Tipo: {gtype}")
            if gdate:
                lines.append(f"  - Prazo: {gdate}")
            if gtarget and not zen_mode:
                lines.append(f"  - Alvo: R$ {gtarget}")
        lines.append("")

    if include_piggy_banks and piggy_banks:
        lines.append("## Cofrinhos (Piggy Banks)")
        lines.append("")
        total_personal = Decimal("0")
        total_investment_cash = Decimal("0")
        personal_count = 0
        investment_count = 0

        for pb in piggy_banks:
            # Skip archived piggy banks in totals
            if pb.get("archived"):
                continue

            pb_name = sanitize_aportalab_tag(pb.get("name", "Cofrinho"))
            pb_scope = pb.get("scope", "PERSONAL_GOAL")
            pb_category = pb.get("category", "PERSONAL_OBJECTIVE")
            pb_target_raw = pb.get("targetAmount")
            pb_cdi = pb.get("yieldRateCdiPct", "")
            pb_balance = compute_piggy_bank_balance(state, pb)

            if pb_scope == "PERSONAL_GOAL":
                total_personal += pb_balance
                personal_count += 1
            else:
                total_investment_cash += pb_balance
                investment_count += 1

            progress_str: Optional[str] = None
            if pb_target_raw:
                target_dec = _to_decimal(pb_target_raw)
                if target_dec > Decimal("0"):
                    pct = min(
                        Decimal("100"),
                        max(Decimal("0"), (pb_balance / target_dec) * Decimal("100")),
                    )
                    progress_str = f"{round2(pct)}%"

            lines.append(f"- **{pb_name}** ({pb_scope} · {pb_category})")
            if zen_mode:
                if progress_str is not None:
                    lines.append(f"  - Progresso: {progress_str}")
                if pb_cdi:
                    lines.append(f"  - Taxa CDI: {pb_cdi}%")
            else:
                lines.append(f"  - Saldo: R$ {round2(pb_balance)}")
                if pb_target_raw:
                    lines.append(f"  - Alvo: R$ {pb_target_raw}")
                if progress_str is not None:
                    lines.append(f"  - Progresso: {progress_str}")
                if pb_cdi:
                    lines.append(f"  - Taxa CDI: {pb_cdi}%")

        lines.append("")
        if zen_mode:
            # Only count non-archived
            lines.append(f"- **Cofrinhos pessoais:** {personal_count}")
            lines.append(f"- **Cofrinhos de caixa de investimentos:** {investment_count}")
        else:
            lines.append(f"- **Total cofrinhos pessoais:** R$ {round2(total_personal)}")
            lines.append(f"- **Total caixa de investimentos:** R$ {round2(total_investment_cash)}")
        lines.append("")

    if include_custody_pools and custody_pools:
        lines.append("## Custody Pools")
        lines.append("")
        for pool in custody_pools:
            pool_name = sanitize_aportalab_tag(pool.get("name", "Pool"))
            pool_institution = pool.get("institution", "")
            pool_yield = pool.get("yieldRateCdiPct", "")
            pool_promo = pool.get("promoEndDate", "")
            # Compute virtualSum from associated non-archived piggy banks
            members = [pb for pb in state.get("piggyBanks") or [] if pb.get("custodyPoolId") == pool.get("id") and not pb.get("archived")]
            virtualSum = sum(
                [compute_piggy_bank_balance(state, pb) for pb in members if pb.get("scope") == "INVESTMENT_CASH"],
                Decimal("0"),
            )
            lastReportedRealBalance = pool.get("lastReportedRealBalance")
            unallocatedYield = None
            if lastReportedRealBalance is not None:
                lastRL = _to_decimal(lastReportedRealBalance)
                unallocatedYield = lastRL.minus(virtualSum) if lastRL is not None else None
            pool_status = pool.get("status", "UNKNOWN")

            lines.append(f"- **{pool_name}**")
            if pool_institution:
                lines.append(f"  - Instituição: {pool_institution}")
            if pool_yield:
                lines.append(f"  - Taxa CDI: {pool_yield}%")
            if pool_promo:
                lines.append(f"  - Fim promocional: {pool_promo}")
            if not zen_mode:
                if virtualSum > Decimal("0"):
                    lines.append(f"  - Virtual: R$ {round2(virtualSum)}")
                if lastReportedRealBalance is not None:
                    lines.append(f"  - Real: R$ {round2(_to_decimal(lastReportedRealBalance))}")
                if unallocatedYield is not None and unallocatedYield != 0:
                    yld_str = round2(unallocatedYield) if unallocatedYield % 1 != 0 else str(int(unallocatedYield))
                    lines.append(f"  - Yield não alocado: {yld_str}")
                lines.append(f"  - Status: {pool_status}")
            else:
                # Zen mode: show relative percentages and counts, omit absolute values
                if pool_yield:
                    lines.append(f"  - Taxa CDI: {pool_yield}%")
                if pool_promo:
                    lines.append(f"  - Fim promocional: {pool_promo}")
                lines.append(f"  - Status: {pool_status}")
                if virtualSum > Decimal("0"):
                    lines.append(f"  - Virtual: —")
                if lastReportedRealBalance is not None:
                    lines.append(f"  - Real: —")
                if unallocatedYield is not None:
                    lines.append(f"  - Yield não alocado: —")
        lines.append("")

    return "\n".join(lines)


# ---------------------------------------------------------------------------
# Main CLI
# ---------------------------------------------------------------------------
def main() -> None:
    parser = argparse.ArgumentParser(
        description="AporteLab Obsidian Sync — sync backup JSON to Markdown note"
    )
    parser.add_argument(
        "--backup",
        required=True,
        help="Path to the AporteLab backup JSON file (schemaVersion 1, 2, or 3)",
    )
    parser.add_argument(
        "--vault",
        required=True,
        help="Path to the vault root directory (--note must be inside this)",
    )
    parser.add_argument(
        "--note",
        required=True,
        help="Path to the Markdown note to update (must be inside --vault)",
    )
    parser.add_argument(
        "--zen",
        action="store_true",
        default=False,
        help="Zen Mode: omit absolute R$ values, output relative percentages/counts only",
    )
    parser.add_argument(
        "--append-if-missing",
        action="store_true",
        default=False,
        help="If APORTELAB:START/END markers are missing, append the block at the end",
    )
    parser.add_argument(
        "--apply",
        action="store_true",
        default=False,
        help="Apply changes to the note (required to write; dry-run is default)",
    )
    parser.add_argument(
        "--include-assets",
        action=argparse.BooleanOptionalAction,
        default=True,
        help="Include assets section in output (default: True)",
    )
    parser.add_argument(
        "--include-piggy-banks",
        action=argparse.BooleanOptionalAction,
        default=True,
        help="Include piggy banks section in output (default: True)",
    )
    parser.add_argument(
        "--include-goals",
        action=argparse.BooleanOptionalAction,
        default=True,
        help="Include goals section in output (default: True)",
    )
    parser.add_argument(
        "--include-custody-pools",
        action=argparse.BooleanOptionalAction,
        default=True,
        help="Include custody pools section in output (default: True)",
    )

    args = parser.parse_args()

    # Load backup
    data = load_backup(Path(args.backup))

    # Path jail check
    resolve_and_check(Path(args.vault), Path(args.note))

    note_path = Path(args.note)

    # Generate markdown content
    md_content = generate_markdown(
        data,
        zen_mode=args.zen,
        include_piggy_banks=args.include_piggy_banks,
        include_assets=args.include_assets,
        include_goals=args.include_goals,
        include_custody_pools=args.include_custody_pools,
    )

    start_marker = "<!-- APORTELAB:START -->"
    end_marker = "<!-- APORTELAB:END -->"
    new_block = escape_r_for_obsidian(md_content.strip())

    current_content = read_note(note_path)

    if current_content:
        try:
            updated = replace_marker_block(
                current_content,
                new_block,
                allow_missing=args.append_if_missing,
            )
        except ValueError as e:
            print(f"Erro: {e}", file=sys.stderr)
            sys.exit(1)
    else:
        if args.append_if_missing:
            updated = start_marker + "\n" + new_block + "\n" + end_marker + "\n"
        else:
            print(
                "Erro: Nota não encontrada e --append-if-missing não passado. "
                "Crie o arquivo manualmente ou use --append-if-missing.",
                file=sys.stderr,
            )
            sys.exit(1)

    if not args.apply:
        print("=== DRY-RUN PREVIEW (use --apply to write) ===")
        print("-" * 60)
        print("Novo conteúdo entre markers:")
        print(start_marker)
        print(new_block)
        print(end_marker)
        print("-" * 60)
        print(
            "Diferença: o conteúdo acima substituirá o bloco entre "
            "<!-- APORTELAB:START --> e <!-- APORTELAB:END --> no arquivo:"
        )
        print(f"  {note_path}")
        return

    try:
        note_path.resolve().parent.mkdir(parents=True, exist_ok=True)
        note_path.write_text(updated, encoding="utf-8")
        print(f"Sucesso: Atualizado '{note_path}'")
    except Exception as e:
        print(f"Erro writing note: {e}", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
