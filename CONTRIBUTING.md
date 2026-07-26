# Contributing

Use Node.js 20 or newer and keep changes compatible with macOS, Linux and
Windows. Start from a clean copy of `.env.example`; never commit credentials,
customer files, runtime tokens, or live provider responses containing private
data.

All product work must preserve the unified execution path:

```text
owner instruction -> CEO MissionPlan -> verifier -> skill/work-package runtime
-> QA -> deliverable manifest
```

New business requests must not become request-specific keyword handlers.
Reusable capabilities require a `skill-manifest.json`, schema validation, an
honest real preflight, mock regression coverage, and production-readiness
evidence where applicable.

Before submitting a change, run:

```bash
npm run build
npm test
npm run validation:secret-scan
```

Changes to AgentTeams, provider adapters, evidence export, or release gates
should additionally run the validation commands described in
`validation/README.md`.
