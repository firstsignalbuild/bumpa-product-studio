# Permission matrix

Studio roles are separate from Shopify staff permissions: a user needs Shopify access to the app **and** a Studio role. Roles are stored per shop in `StaffRole`; the first administrator comes from `STUDIO_BOOTSTRAP_ADMINS`. Every server action checks the capability again; hiding a button is never the only control. Bulk jobs recheck the initiating user's role before each product and pause (`paused_reauth`) if it was removed.

| Capability | Viewer | Merchandiser | Catalog manager | Wholesale editor | Reviewer | Administrator |
|---|---|---|---|---|---|---|
| See catalog and readiness | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Preview saved product | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Preview unsaved edits |  | ✓ | ✓ |  | ✓ |  |
| Edit content (identity, merchandising, details, SEO, media) |  | ✓ | ✓ |  |  |  |
| Create Shopify drafts |  | ✓ |  |  |  |  |
| Submit for review |  | ✓ |  |  |  |  |
| Edit SKU and barcode |  |  | ✓ |  |  |  |
| See compare-at price |  |  | ✓ |  | ✓ |  |
| Edit base price |  |  | ✓ |  |  |  |
| Run bulk jobs |  |  | ✓ |  |  |  |
| See wholesale tab values |  |  |  | ✓ | ✓ |  |
| Edit wholesale fields, partner files |  |  |  | ✓ |  |  |
| Edit safety fields, record verification |  |  |  |  | ✓ |  |
| Approve / request changes |  |  |  |  | ✓ |  |
| Manage roles, templates, warning library, integrations, audit |  |  |  |  |  | ✓ |

Roles combine. A typical setup: the merchandising lead is Merchandiser + Catalog manager, the compliance owner is Reviewer, and one or two people are Administrator.

**Deliberate gaps:** nobody can edit tags, handle, status or publications in Studio v1; nobody can write `custom.variant_group`; nobody can type free-text safety warnings (only approved library entries); review approval never publishes anything.

Source of truth: `app/lib/domain/roles.ts` (`ROLE_CAPABILITIES`).
