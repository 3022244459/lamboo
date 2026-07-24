# Security policy

Please report suspected vulnerabilities privately to the repository owner
before public disclosure. Include the affected version, reproduction steps,
impact, and a safe proof of concept. Do not include real customer secrets.

The repository intentionally excludes `.env`, `data/runtime`, generated
provider evidence containing private fields, local databases, OAuth tokens and
private keys. Run `npm run competition:secret-scan` before publishing any
branch or archive.

High-risk actions—including payments, refunds, account automation, destructive
file operations, browser automation and external network writes—must require
the approval and audit policy defined by the capability runtime. A missing
credential or authorization must produce `needs_config` or `blocked`, never a
fabricated success.
