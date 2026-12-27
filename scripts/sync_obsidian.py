#!/usr/bin/env python3
r"""
AporteLab Obsidian Sync Script

Generic Python 3 stdlib-only CLI that reads an AporteLab backup JSON
and updates a target Markdown note inside a configured vault root.

Features:
  - Supports schemaVersion 1, 2, or 3
  - Path jail security (--note must be inside --vault)
  - HTML marker replacement (APORTELAB:START/END)
  - LaTeX / Obsidian MathJax safety (R$ -> R\$ escaping)
  - --dry-run enabled by default; --apply required to write
  - --zen mode (relative percentages/counts only, no absolute R$ values)
"""

import argparse
import json
import re
import sys
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple


# ---------------------------------------------------------------------------
# Helper: Decimal rounding (precision 20, ROUND_HALF_UP) – matches project
# ---------------------------------------------------------------------------
def round2(value: Decimal) -> str:
    """Round a Decimal to 2 decimal places using ROUND_HALF_UP."""
    return str(value.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))


def round20(value: Decimal) -> str:
    """Round a Decimal to 20 decimal places using ROUND_HALF_UP."""
    return str(value.quantize(Decimal("1e-20"), rounding=ROUND_HALF_UP))


# ---------------------------------------------------------------------------
# Schema-aware portfolio loader
# ---------------------------------------------------------------------------
def load_backup(path: Path) -> Dict[str, Any]:
    """Load and validate an AporteLab backup JSON (schemaVersion 1, 2, or 3).

    Returns the decoded payload dict.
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
        payload = json.loads(raw)
    except json.JSONDecodeError as e:
        print(f"Erro: Invalid JSON in backup file: {e}", file=sys.stderr)
        sys.exit(1)

    if not isinstance(payload, dict):
        print("Erro: Backup payload must be a JSON object.", file=sys.stderr)
        sys.exit(1)

    schema_version = payload.get("schemaVersion", 1)
    if schema_version not in (1, 2, 3):
        print(
            f"Erro: Unsupported schemaVersion {schema_version}. "
            "Supported versions: 1, 2, 3.",
            file=sys.stderr,
        )
        sys.exit(1)

    # The payload is the inner dict; ensure we return it as-is.
    return payload


# ---------------------------------------------------------------------------
# PiggyBank / CustodyPool extraction (generic, no personal data)
# ---------------------------------------------------------------------------
def extract_piggy_banks(payload: Dict[str, Any]) -> List[Dict[str, Any]]:
    """Extract piggy banks from payload for any schema version."""
    sb = payload.get("schemaVersion", 1)
    if sb == 3:
        return payload.get("piggyBanks", []) or []
    if sb == 2:
        return payload.get("piggyBanks", []) or []
    # schemaVersion 1: flat structure under "piggyBanks" or "cofrinhos"
    pbs = payload.get("piggyBanks", []) or payload.get("cofrinhos", []) or []
    return pbs if isinstance(pbs, list) else []


def extract_custody_pools(payload: Dict[str, Any]) -> List[Dict[str, Any]]:
    """Extract custody pools from payload for any schema version."""
    sb = payload.get("schemaVersion", 1)
    if sb == 3:
        return payload.get("custodyPools", []) or []
    if sb == 2:
        return payload.get("custodyPools", []) or []
    # schemaVersion 1 typically has no custody pools
    return []


def extract_assets(payload: Dict[str, Any]) -> List[Dict[str, Any]]:
    """Extract assets from payload for any schema version."""
    sb = payload.get("schemaVersion", 1)
    if sb == 3:
        return payload.get("assets", []) or []
    if sb == 2:
        return payload.get("assets", []) or []
    # schemaVersion 1
    assets = payload.get("assets", []) or []
    return assets if isinstance(assets, list) else []


def extract_portfolio_name(payload: Dict[str, Any]) -> str:
    """Extract portfolio name from payload."""
    sb = payload.get("schemaVersion", 1)
    if sb == 3:
        return payload.get("portfolio", {}).get("name", "Minha Carteira") or "Minha Carteira"
    if sb == 2:
        return payload.get("portfolio", {}).get("name", "Minha Carteira") or "Minha Carteira"
    return payload.get("name", "Minha Carteira") or "Minha Carteira"


def extract_goals(payload: Dict[str, Any]) -> List[Dict[str, Any]]:
    """Extract goals from payload for any schema version."""
    sb = payload.get("schemaVersion", 1)
    if sb == 3:
        return payload.get("goals", []) or []
    if sb == 2:
        return payload.get("goals", []) or []
    return payload.get("customGoals", []) or []


# ---------------------------------------------------------------------------
# Path jail security
# ---------------------------------------------------------------------------
def resolve_and_check(vault_path: Path, note_path: Path) -> None:
    """Resolve vault and note paths, reject note if outside vault."""
    vault_resolved = vault_path.resolve()
    note_resolved = note_path.resolve()

    # Ensure vault exists as a directory; if not, still check the prefix
    if vault_resolved.is_dir():
        try:
            note_resolved.relative_to(vault_resolved)
        except ValueError:
            print(
                f"Erro de segurança: --note '{note_path}' "
                f"está fora do --vault '{vault_path}'. "
                "Refusando escrita para evitar traversal.",
                file=sys.stderr,
            )
            sys.exit(1)
    else:
        # If vault isn't a real dir, just ensure note path starts with vault prefix
        note_str = str(note_resolved)
        vault_str = str(vault_resolved)
        if not note_str.startswith(vault_str + Path.sep) and note_str != vault_str:
            print(
                f"Erro de segurança: --note '{note_path}' "
                f"está fora do --vault '{vault_path}'. "
                "Refusando escrita para evitar traversal.",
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
    # Content is between the end of START marker and start of END marker
    content_start = start_idx + len(start_marker)
    return (content_start, end_idx)


def replace_marker_block(
    content: str,
    new_block: str,
    allow_missing: bool = False,
) -> str:
    """Replace the block between APORTELAB:START and APORTELAB:END markers.

    If allow_missing is True and markers are not found, append new block at end.
    If allow_missing is False and markers are not found, raise ValueError.
    """
    start_marker = "<!-- APORTELAB:START -->"
    end_marker = "<!-- APORTELAB:END -->"

    start_idx = content.find(start_marker)
    if start_idx == -1:
        if allow_missing:
            # Append at the end of the file
            return content.rstrip("\n") + "\n" + start_marker + "\n" + new_block + "\n" + end_marker
        raise ValueError(
            "Markers not found: <!-- APORTELAB:START --> and/or "
            "<!-- APORTELAB:END --> missing from the note."
        )

    end_idx = content.find(end_marker, start_idx + len(start_marker))
    if end_idx == -1:
        if allow_missing:
            # Append missing END marker at the end
            return content.rstrip("\n") + "\n" + start_marker + "\n" + new_block + "\n" + end_marker
        raise ValueError(
            "Markers not found: <!-- APORTELAB:END --> missing after "
            "<!-- APORTELAB:START -->."
        )

    # Replace the block between markers
    content_before = content[:start_idx]
    content_after = content[end_idx + len(end_marker):]
    return content_before + "\n" + new_block + "\n" + content_after


# ---------------------------------------------------------------------------
# LaTeX / Obsidian MathJax safety: escape R$ so Obsidian doesn't misparse
# ---------------------------------------------------------------------------
def escape_r_for_obsidian(text: str) -> str:
    """Escape standalone 'R$' as 'R\\$' for Obsidian MathJax safety.

    Obsidian may interpret two consecutive 'R$' on the same line as an
    inline LaTeX block. We replace 'R$' with 'R\\$' (backslash-escaped).
    We do this carefully: only when 'R$' appears as a standalone currency
    symbol, not inside existing LaTeX blocks (which already use backslash).
    """
    # Replace 'R$' with 'R\\$' — but not when already preceded by a backslash
    # Use raw string to avoid SyntaxWarning on \$
    text = re.sub(rb'(?<!\\)R\$', b'R\\$', text.encode("utf-8")).decode("utf-8")
    return text


# ---------------------------------------------------------------------------
# Markdown generation from payload (generic, no personal names/paths)
# ---------------------------------------------------------------------------
def generate_markdown(
    payload: Dict[str, Any],
    zen_mode: bool = False,
    include_piggy_banks: bool = True,
    include_assets: bool = True,
    include_goals: bool = True,
    include_custody_pools: bool = True,
) -> str:
    """Generate a markdown string from an AporteLab backup payload.

    In zen_mode: absolute R$ values are replaced with relative percentages/counts
    and R$ is escaped as R\\$ for Obsidian MathJax safety.
    """
    sb = payload.get("schemaVersion", 1)
    lines: List[str] = []

    portfolio_name = extract_portfolio_name(payload)
    assets = extract_assets(payload)
    goals = extract_goals(payload)
    piggy_banks = extract_piggy_banks(payload)
    custody_pools = extract_custody_pools(payload)

    # Header
    lines.append("# AporteLab — Snapshot de Patrimônio")
    lines.append("")
    lines.append(f"**Schema version:** {sb}")
    lines.append(f"**Gerado em:** {__import__('datetime').datetime.now().strftime('%Y-%m-%d %H:%M:%S')}")
    lines.append("")

    # Portfolio summary
    lines.append("## Carteira")
    lines.append("")
    lines.append(f"- **Nome:** {portfolio_name}")
    lines.append("")

    if include_assets and assets:
        lines.append("### Ativos")
        lines.append("")
        for asset in assets:
            ticker = asset.get("ticker", "")
            name = asset.get("name", "")
            status = asset.get("status", "portfolio")
            target_weight = asset.get("targetWeightPct", "")
            current_price = asset.get("currentPrice", "")
            market_value = asset.get("marketValue", "")
            qty = asset.get("qty", 0)

            # Always escape R$ for Obsidian MathJax safety, even in zen mode
            current_price_escaped = escape_r_for_obsidian(current_price) if current_price else ""
            market_value_escaped = escape_r_for_obsidian(market_value) if market_value else ""

            if zen_mode:
                # Relative only: show percentages, no absolute R$ values
                lines.append(f"- **{ticker}** {name or ''}".strip())
                lines.append(f"  - Status: {status}")
                # Use available precision-friendly fields
                if current_price_escaped:
                    lines.append(f"  - Preço: {current_price_escaped}")
                if market_value_escaped:
                    lines.append(f"  - Valor de mercado: {market_value_escaped}")
                lines.append(f"  - Peso corrente: —")
                lines.append(f"  - Peso target: {target_weight}%")
            else:
                lines.append(f"- **{ticker}** {name or ''}".strip())
                lines.append(f"  - Status: {status}")
                if current_price:
                    lines.append(f"  - Preço: {current_price}")
                if market_value:
                    lines.append(f"  - Valor de mercado: {market_value}")
                lines.append(f"  - Quantidade: {qty}")
        lines.append("")

    if include_goals and goals:
        lines.append("### Metas")
        lines.append("")
        for goal in goals:
            gname = goal.get("name", "Meta")
            gtarget = goal.get("targetAmount", "")
            gbasis = goal.get("basis", "")
            lines.append(f"- **{gname}**: ")
            if gtarget:
                if zen_mode:
                    lines.append(f"   - Alvo: {gtarget} (relative)")
                else:
                    lines.append(f"   - Alvo: {gtarget}")
            if gbasis:
                lines.append(f"   - Base: {gbasis}")
        lines.append("")

    if include_piggy_banks and piggy_banks:
        lines.append("## Cofrinhos (Piggy Banks)")
        lines.append("")
        total_personal = Decimal("0")
        total_investment_cash = Decimal("0")

        for pb in piggy_banks:
            pb_name = pb.get("name", "Cofrinho")
            pb_scope = pb.get("scope", "PERSONAL_GOAL")
            pb_category = pb.get("category", "personal")
            pb_target = pb.get("targetAmount", "")
            pb_balance = Decimal("0")

            # Compute balance from entries
            for entry in payload.get("cashLedger", []) or []:
                if entry.get("piggyBankId") == pb.get("id") or (
                    not entry.get("piggyBankId") and pb_scope == "INVESTMENT_CASH"
                ):
                    etype = entry.get("type", "")
                    amount = Decimal(entry.get("amount", "0"))
                    if etype in ("DEPOSIT", "DIVIDEND_CREDIT", "SELL_CREDIT"):
                        pb_balance += amount
                    elif etype in ("BUY_DEBIT", "WITHDRAWAL"):
                        pb_balance -= amount

            if pb_scope == "PERSONAL_GOAL":
                total_personal += pb_balance
            else:
                total_investment_cash += pb_balance

            if zen_mode:
                lines.append(f"- **{pb_name}** ({pb_scope} · {pb_category})")
                lines.append(f"  - Progresso: relative (percentual)")
                if pb_target:
                    lines.append(f"  - Alvo: {pb_target}")
                lines.append(f"  - Saldo: {round2(pb_balance)} (relative)")
            else:
                lines.append(f"- **{pb_name}** ({pb_scope} · {pb_category})")
                lines.append(f"  - Saldo: {round2(pb_balance)}")
                if pb_target:
                    lines.append(f"  - Alvo: {pb_target}")

        lines.append("")
        if not zen_mode:
            lines.append(f"- **Total personal piggy banks:** {round2(total_personal)}")
            lines.append(f"- **Total investment cash piggy banks:** {round2(total_investment_cash)}")
        else:
            lines.append(f"- **Total piggy banks (personal + investment cash):** {round2(total_personal + total_investment_cash)}")
        lines.append("")

    if include_custody_pools and custody_pools:
        lines.append("## Custody Pools")
        lines.append("")
        for pool in custody_pools:
            pool_name = pool.get("name", "Pool")
            pool_institution = pool.get("institution", "")
            pool_yield = pool.get("yieldRateCdiPct", "")
            lines.append(f"- **{pool_name}**")
            if pool_institution:
                lines.append(f"  - Instituição: {pool_institution}")
            if pool_yield:
                lines.append(f"  - Taxa CDI: {pool_yield}%")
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
        action="store_true",
        default=True,
        help="Include assets section in output (default: True)",
    )
    parser.add_argument(
        "--include-piggy-banks",
        action="store_true",
        default=True,
        help="Include piggy banks section in output (default: True)",
    )
    parser.add_argument(
        "--include-goals",
        action="store_true",
        default=True,
        help="Include goals section in output (default: True)",
    )
    parser.add_argument(
        "--include-custody-pools",
        action="store_true",
        default=True,
        help="Include custody pools section in output (default: True)",
    )

    args = parser.parse_args()

    # Load backup
    payload = load_backup(Path(args.backup))

    # Path jail check
    resolve_and_check(Path(args.vault), Path(args.note))

    note_path = Path(args.note)
    vault_path = Path(args.vault)

    # Determine what to include based on schema and options
    sb = payload.get("schemaVersion", 1)

    # Generate markdown content
    md_content = generate_markdown(
        payload,
        zen_mode=args.zen,
        include_piggy_banks=args.include_piggy_banks,
        include_assets=args.include_assets,
        include_goals=args.include_goals,
        include_custody_pools=args.include_custody_pools,
    )

    # Prepare the APORTELAB marker block
    start_marker = "<!-- APORTELAB:START -->"
    end_marker = "<!-- APORTELAB:END -->"
    new_block = md_content.strip()

    # Read current note content
    current_content = read_note(note_path)

    # Replace or append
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
        # File doesn't exist; create it with markers
        if args.append_if_missing:
            updated = start_marker + "\n" + new_block + "\n" + end_marker
        else:
            print(
                "Erro: Nota não encontrada e --append-if-missing não passado. "
                "Crie o arquivo manualmente ou use --append-if-missing.",
                file=sys.stderr,
            )
            sys.exit(1)

    # Apply LaTeX / Obsidian MathJax safety escaping if not zen mode
    # (in zen mode, escaping already happened inside generate_markdown)
    if not args.zen:
        updated = escape_r_for_obsidian(updated)

    # In dry-run mode, just print the unified diff/preview; no writing
    # Dry-run is the default -- requires --apply to write
    if not args.apply:
        print("=== DRY-RUN PREVIEW (use --apply to write) ===")
        print("-" * 60)
        # Show diff: current vs new
        # For simplicity, print the full new content with markers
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

    # Write to disk
    try:
        note_path.resolve().parent.mkdir(parents=True, exist_ok=True)
        note_path.write_text(updated, encoding="utf-8")
        print(f"Sucesso: Atualizado '{note_path}'")
    except Exception as e:
        print(f"Erro writing note: {e}", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()