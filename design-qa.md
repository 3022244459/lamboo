# Design QA — Plugin Marketplace capability states

Result: **passed**

Verified in the real local app at the Integration Center → Plugin Marketplace state.

- 72 marketplace entries render in the complete directory.
- Provider-specific icon assets load successfully; broken icon count is 0.
- The marketplace has no page-level horizontal overflow at the tested desktop viewport.
- Canva is visibly marked `尚未接入` and exposes no install action.
- Canva detail explicitly says `这不是当前可用能力` and explains the package / authorization / Runtime Smoke Test boundary.
- The catalog/detail split keeps the provider list readable while leaving capability status, permissions, package, review, and rollback information in the detail panel.
- Catalog-only providers are consistently presented as unavailable rather than as fake installed or callable capabilities.

Evidence screenshot: `.codex-plugin-marketplace-capability-states.png`.
