# Changelog

## 0.0.2

- Versioned local lineage snapshots with checksums and atomic, no-replace publication.
- ContextBlock origin identity survives repeated branching; selection source tracked separately.
- Virtual History combines inherited snapshots with new native Codex turns.
- Checkbox and read output show inherited/native provenance.
- Persist lineage only after confirmed injection; report partial success and preserve recovery snapshot on metadata failure.
- Conservative deduplication for future injected UI projections; ambiguous identity fails closed.
- Real gpt-5.5 A → B → C acceptance validates included inherited/native facts, excluded inherited codename/canary, provenance, and immutable A/B turns.

## 0.0.1

- Codex app-server integration with generated local protocol types.
- Thread listing and reading, including paginated history.
- Turn normalization and arbitrary checkbox selection.
- Context Compiler preserves source chronology.
- Selective-context thread creation and model-visible history injection.
- Real inclusion/exclusion acceptance validation and cross-process resume.
- HistoryStays branding; tests default to gpt-5.5 with HISTORYSTAYS_TEST_MODEL override.
