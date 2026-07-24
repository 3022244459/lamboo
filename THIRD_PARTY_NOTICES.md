# Third-party notices and boundary disclosure

This repository is distributed under Apache-2.0. Third-party components remain
under their own licenses. The authoritative license text for every installed
package is the copy shipped in `node_modules` or linked by that package's
registry metadata.

## Direct runtime and development dependencies

| Component | Declared license |
| --- | --- |
| `@remotion/bundler`, `@remotion/renderer`, `remotion` | See each package's bundled `LICENSE.md` |
| `@rive-app/canvas`, `better-auth`, `iconv-lite`, `mailparser`, `pdfkit`, `pg`, `pixi.js`, `qrcode`, `react`, `react-dom`, `electron`, `electron-builder` | MIT |
| `alipay-sdk` | ISC |
| `jszip` | MIT OR GPL-3.0-or-later |
| `mammoth` | BSD-2-Clause |
| `pdf-parse`, `playwright`, `xlsx` | Apache-2.0 |

Transitive dependencies are enumerated by `package-lock.json` and retain their
own notices. A release maintainer should regenerate the software-bill-of-
materials and license report after changing dependencies.

## Hosted services and closed models

The source includes optional adapters for Alibaba Cloud SLS, Tablestore and
IQS, Alipay, DeepSeek, OpenAI, Google Gemini, Tavily, SMTP/email, enterprise
webhooks, and other external providers. Those services are not redistributed
by this repository. Their use requires the operator's own account,
authorization, credentials, terms acceptance, quotas, and fees. A configured
adapter is not proof that a provider is connected; runtime evidence must show a
real provider call or an honest `needs_config`/`blocked` result.

## Competition data and privacy

The deterministic competition cases use synthetic merchant, order, complaint,
refund and service-level data. They contain no real customer credentials or
personal data. Live-evidence exports remove tokens, authorization headers,
cookies, connection strings and raw secret values. A real enterprise
deployment remains responsible for consent, retention, access control and
applicable data-protection law.

## Brand and content

Third-party product names and marks are used only to identify compatible
interfaces. No third-party logo, dataset, model output or documentation is
relicensed as original lamboo work. Generated artifacts remain subject to the
input-data rights and provider terms chosen by the operator.
