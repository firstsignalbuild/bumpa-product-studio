# Rules for anyone (human or agent) changing Bumpa Product Studio

- Spec: docs/PRD-v1.1.md, docs/discovery.md, docs/field-map.md. The field registry in app/lib/domain/fields.ts is the field map as code.
- Metafields use the `custom` namespace only, never `bumpa`. Never read or write `custom.variant_group`.
- Never change the type of a populated field. Provisioning is additive, dry run first, `--apply` only after owner approval.
- Tags, handle, status and publications are read-only in v1. Review never publishes.
- Studio never generates or certifies safety statements. Warnings come from the approved library only.
- Never substitute the DTC price for wholesale pricing.
- Never touch the production shop (bumpabuilt.com). Dev shop: bumpa-redirect-dev.myshopify.com.
- Never print or log tokens. Audit details are redacted.
- Admin API version is pinned to 2026-10.
- Report simulated (demo/fixture) test results as simulated, never as live.
