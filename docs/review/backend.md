# Server and API contract review

Reviewed `6e9c387` against `master`, including the full implementations in the touched files. Line references below are to the reviewed revision. The baseline integration check passed. The baseline Worker entry was 395,398 bytes; the benchmark measured zero schema queries, 2 D1 trips for ordinary font/history operations, and 3 for a stale save.

## 1. Structural regressions

- **Implement — an endpoint should declare its method and path once** (`worker/index.ts:74–202`, extended by this branch). One function owns session lookup, four segment-count checks, ten method branches, document validation, SQL, and cache policy. Give the entry point the auth/error boundary, and put the resource operations directly in a method/path table. Match the existing segment grammar once, retaining authenticated fallback 404s and empty-segment tolerance. Keep owner predicates visible in the SQL; a generic repository or middleware framework would obscure the most important invariant.
- **Implement — the benchmark is isolated at build time but leaks into normal development queries** (`worker/index.ts:214–224`, `worker/utils/db-timing.ts:7–53`, introduced). The development/localhost gate already removes the instrumentation from production; keep it and the timing contract. Avoid statement proxies and measurement calls when a request has no active timing store. Keep the stable dev database facade so Better Auth instruments its own queries during benchmarks.

## 2. Missed code-judo opportunities

- **Implement — let SQL project response field names** (`worker/index.ts:61–72, 89–94, 116–121, 154–160, 184–186`, pre-existing pattern extended here). Font reads duplicate the browser contract with a mapping object and a nullable document column that never actually comes back null. Alias summary columns in the projection and use the existing shared summary types; require the serialized document only on detail reads. For versions, keep just the numeric-to-boolean conversion and the left-join sentinel. Preserve response keys, order, and ETag inputs.
- **Implement — delete the dynamically assembled optimistic-save predicate** (`worker/index.ts:126–139`, modified here). Use one static conditional update with a separate legacy/unconditional flag. Use the same timestamp projection for both the update result and the conflict read. **Reject** adding a read to every successful save to batch the conflict path: the atomic SQL update already prevents lost updates, and only the failed compare needs a follow-up read. Keep the existing timestamp floor, insert-from-owned-font, empty-history left join, cascade, and retention trigger (`migrations/0003_fonts_belong_to_accounts.sql:18–26`, `migrations/0004_prune_auto_versions.sql:4–16`). No migration is warranted.

## 3. Spaghetti and branching

- **Implement — one bounded JSON-object boundary and one required-document boundary** (`worker/index.ts:27–51,96–103,123–133,162–173,188–190`, pre-existing pattern extended here). A generic cast pretends to validate fields, then three writes repeat the document check and serialization. Read and narrow the object once; normalize the document and preview together for document writes, while rename only reads its label. Bound streaming input while preserving the declared-byte and decoded-text size checks, 413/400 messages, accepted document shapes (including arrays), and field coercions.

## 4. Boundaries and types

- **Implement — compare the configuration that actually builds the cached auth instance** (`worker/auth.ts:48–57,106–110`, pre-existing). The comment says per-origin cache; the code has one slot, and only checks origin while capturing D1 and invite configuration. Keep a single slot, but include its binding and auth config in the reuse check. Keep the pinned origin, live server-side session lookup, and Better Auth settings. **Reject** switching to Better Auth's dynamic host options or changing cookie caching: either can change trusted-origin or sign-out behavior.
- **Implement — simplify the browser request and prefetch contracts in place** (`src/lib/api.ts:12–32,43–72`, pre-existing transport, new prefetch). Callers all use JSON and none supply arbitrary headers, so accept method and payload and serialize in one place. Keep the hover-to-open handoff, but let a failed request remove only its own entry; prune expired entries on further prefetches and clear entries on an observed 401 before notifying auth. **Reject** using HTTP cache alone: it would revalidate on click and lose the in-flight handoff. Revocation is enforced by the Worker on every font API request.

## 5. File size

- **Reject a size-driven split** (`worker/index.ts:1–226`, `scripts/api-check.ts:49–162`). Nothing is near 1,000 lines. Extract the resource route table and input boundary because they change for different reasons. Keep the integration scenarios together so the auth, owner, and cleanup lifecycle remains visible.

## 6. Modularity

- **Implement — give one helper ownership of the complete weak ETag response** (`worker/index.ts:93–94,120–121`, `worker/utils/font-cache.ts:3–16`, introduced). Put both tag formats beside their matching policy and let the existing JSON response helper take optional headers. Keep lazy document parsing, weak/strong/list/wildcard matching, `Vary: Cookie`, and the current 304 headers. **Reject** a metadata-first read: it would add a round trip to a normal detail load.

## 7. Legibility and maintainability

- **Implement — use native byte operations for existing credentials** (`worker/auth.ts:13–46`, pre-existing). Use Workers' timing-safe comparator and native hex codecs instead of handwritten byte loops. Keep normalization, salt size, iteration count, digest size, on-disk format, and the invite comparison's trim/length behavior. **Reject** changing password algorithms or adding hash migration in a behavior-preserving refactor.
- **Implement — make checks fail when a revalidation row disappears** (`scripts/api-bench.ts:99–102`, introduced). The benchmark silently skips a missing ETag. Require it and add targeted integration coverage for path normalization, body streaming, and response/error boundaries the refactor touches. Keep benchmark samples sequential so writes, revisions, and the retention test describe the same workload.
