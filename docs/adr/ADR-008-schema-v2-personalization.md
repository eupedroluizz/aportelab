# ADR-008: Schema v2 Personalization & Flexible Goals

## Status
Accepted

## Context
AporteLab v1.1b introduces advanced personalization options, flexible target configuration (`goalBasis`, `targetShares`, `targetDate`, `customGoals`), and local user profile management (`ownerDisplayName`, `ownerEmailLocal`, `uiPreferences`). To ensure data integrity and zero-cost serverless local-first reliability, Schema version 2 (`SCHEMA_VERSION = 2`) is adopted with strict backwards compatibility and SHA-256 backup envelope validation.

## Decision
1. **Schema Evolution (`SCHEMA_VERSION = 2`):**
   - Extend `PortfolioSchema` to support optional `ownerDisplayName`, `ownerEmailLocal`, `customFundingCategories`, and `uiPreferences`.
   - Add `UiPreferencesSchema` containing layout configurations (`goalsLayout`, `walletLayout`, `homeGoalDisplay`), menu visibility toggles (`hiddenNavIds`), and home widget visibility toggles (`hiddenHomeWidgets`).
   - Hard invariant: Visão Geral (`/`) and Lançamentos (`/lancamentos`) can never be hidden via `hiddenNavIds`.

2. **Backward Compatibility & Validation:**
   - Pre-migration hooks check existing backup and store state formats, validating SHA-256 envelopes prior to state hydration.
   - Fallbacks handle missing `uiPreferences` or profile fields gracefully.

3. **Action Patch Operations:**
   - Introduce new patch operations `UPSERT_CUSTOM_GOAL` and `DELETE_CUSTOM_GOAL` in the AI Action Patch engine, enabling programmatic goal management with strict dry-run diffing and Undo support.

## Consequences
- Enhanced user customization without compromising strict type safety or CVM Res. 19/20 compliance.
- Full local-first persistence via IndexedDB and secure SHA-256 backup envelopes.
