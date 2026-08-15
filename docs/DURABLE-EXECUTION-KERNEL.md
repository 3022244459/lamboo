# Lamboo Durable Execution Kernel

Phase 2 turns a verified MissionPlan into a restart-safe background execution. The durable execution kernel is a generic runtime boundary; it does not add request-specific handlers.

## Runtime contract

Every executing Mission owns a scoped workspace under its output directory:

```text
<mission-output>/.lamboo-runtime/
  workspace.json
  queue.json
  checkpoint.json
  execution.lease.json
  events.jsonl
  receipts/
  logs/
  tmp/
```

The owner-visible artifact directory remains separate from these hidden runtime records.

The queue and checkpoint record only Mission/work-package state, hashes, receipt references, and Vault references. Plain credentials are never written into the Mission workspace.

## Execution invariants

- HTTP accepts a verified Mission and returns after it is durably queued; worker execution continues in the background.
- A local filesystem lease prevents duplicate desktop runtimes from owning the same Mission. PostgreSQL fenced leases remain the distributed authority when enabled.
- Every work-package transition produces an ordered checkpoint before the owner-visible state is persisted.
- The dispatcher scans due `queued`, `running`, `resuming`, and `retry_wait` workspaces. Active leases suppress duplicate recovery.
- Transient failures use bounded exponential retry. Credential failures become `waiting_config` and preserve the original Mission checkpoint.
- After the credential is restored and verified, the existing integration resume flow continues the same Mission instead of creating a replacement Mission.
- Application restart recovery rehydrates completed work packages from the execution projection and runs only unfinished work.

## Unified tool protocol

Browser, terminal, file, external-provider, and internal tools use `lamboo.tool-invocation.v1`. The envelope contains:

- Mission, execution, and work-package identity
- tool family, action, and effect
- timeout and retry contract
- input digest and declared input references
- Vault credential references, never secret material
- deterministic idempotency key

External writes receive a durable `lamboo.external-operation-receipt.v1` before the provider call. A completed receipt is reused after restart. A pending or unknown receipt blocks automatic retry and requires provider reconciliation. Non-idempotent writes are limited to one provider attempt even when a larger generic retry budget exists.

## Verification

Run:

```bash
npm run check:durable-execution
```

The regression covers background completion, simulated desktop restart recovery, local lease fencing, checkpoint redaction, browser/terminal/file protocol classification, durable receipt replay, ambiguous external writes, bounded retries, and Vault credential recovery.
