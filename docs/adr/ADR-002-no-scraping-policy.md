# ADR-002: Strict No-Scraping Policy

- **Status:** Accepted
- **Date:** 2026-12-23
- **Deciders:** AporteLab Architecture

## Context

Many personal Brazilian investment dashboards attempt to pull portfolio positions or fundamentals by:
1. Automating private broker logins (unofficial broker APIs, session cookie replay, or headless browser scraping); or
2. Scraping retail financial portals (such as StatusInvest, Investidor10, FundsExplorer, or Fundamentus) to extract P/VP, LPA, VPA, and dividend tables.

For a public, MIT-licensed, zero-cost serverless project deployed on Vercel, scraping introduces severe legal, security, reliability, and ethical risks:
- **Terms of Service & legal exposure:** Automated scraping of proprietary portals violates Terms of Service and creates reputational and legal liability in a public open-source repository.
- **Anti-bot & cloud IP blocks:** Financial portals deploy Cloudflare Turnstile, WAF challenges, and TLS fingerprinting that consistently block AWS/Vercel serverless IP ranges, causing brittle 403/captcha outages.
- **Credential & security risk:** Unofficial broker integrations encourage users to share credentials, certificates, or session tokens with third-party code — directly contradicting AporteLab's Local-First privacy posture.
- **Maintenance burden:** Fragile HTML/CSS selectors break silently whenever third-party layouts change, silently corrupting valuation figures.

## Decision

Adopt a **strict, zero-exception No-Scraping Policy** across the entire AporteLab codebase, ETL scripts, and future roadmap:

1. **No unofficial broker integrations:** AporteLab will never authenticate against private broker endpoints, replay broker session tokens, or automate brokerage web portals.
2. **No HTML/WAF scraping of third-party financial portals:** Never fetch, parse HTML from, or bypass anti-bot controls on retail financial websites.
3. **Sanctioned data ingestion channels only:**
   - **Official open government data:** BCB SGS, IBGE SIDRA, CVM Dados Abertos (`inf_mensal_fii_YYYY.zip`), and (planned v1.2+) Tesouro Transparente CKAN/CSV.
   - **Public market APIs / libraries:** `yahoo-finance2` v4, AwesomeAPI, BrasilAPI, and optional token-authenticated `brapi.dev`.
   - **User-controlled input & official exports:** Fast manual entry, editable historical closing price lookup (`close`), user `manualOverrides` (`vpReference`, `lpa`, `vpa`, `dpaBase`, `manualCeiling`), AI `Action Patch` imports, and (planned v1.2+) official B3 Investor Area `.xlsx` file import with formula-injection sanitization.

## Consequences

### Positive
- Clean legal and ethical posture suitable for a public MIT open-source repository.
- Zero credential handling and zero risk of locking user brokerage accounts.
- High long-term reliability: official government endpoints (BCB, IBGE, CVM) and structured JSON APIs do not break on cosmetic UI redesigns.
- Transparent provenance: every figure is either traceable to a public API/ETL snapshot or explicitly marked as a user override.

### Negative / Trade-offs
- Some nuanced fundamental ratios (e.g., bank-specific adjusted metrics or same-day FII vacancy updates) are not auto-populated from retail aggregators.
- Mitigated by `AssetConfig.manualOverrides` (`vpReference`, `vpReferenceDate`, `lpa`, `vpa`, `dpaBase`, `manualCeiling`, `pvpCap`), which users or AI agents (`SET_MANUAL_OVERRIDES`) can update at any time.

## Implementation Notes
- Enforced as a mandatory rule in `.agents/rules/security.md` and `AGENTS.md`.
- All upstream providers live under `src/lib/market/providers/` and `scripts/etl/`, using only JSON/CSV/ZIP endpoints with `AbortSignal.timeout` and Zod/allowlist validation.
