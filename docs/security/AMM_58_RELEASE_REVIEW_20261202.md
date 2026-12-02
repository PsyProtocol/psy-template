# AMM 58 release review, 2 December 2026

**Release decision: staging candidate. Production financial activation remains pending.**

The selected-order AMM uses one shared vault (570752) and QA assets 56 and 57. The ordinary trader for this acceptance is 1136000. Network fees are paid in test PSY. The deployment uses deterministic settlement of selected orders. It provides neither authenticated whole-market inclusion nor a production randomness guarantee.

## Contract and application changes

The generator now exposes order checks, funding cursors, quote rounding and reserve updates in readable steps. Pre/post comparisons of eight generated sources across fixture and current asset configurations found byte-for-byte matches. The AMM 58 batch source SHA-256 is `c1edc2894902f9f72b5f7415b3b8c40ac3da48f4ddd5c10112de4548402af40e`. This release requires no contract redeployment. [Generator](../../amm/u124/generate.mjs)

The gateway checks the original plan window against all configured Realm heads and the coordinator after assembling its snapshot. A readable historical snapshot remains available when planning is refused. The wallet checks the window at the beginning and end of its dispatch preflight. Where endpoints differ, it checks the signing account leaf and approved contract anchors against their newer Realm heads as well as the common checkpoint. Proof verification, exact-request identity, one-send intent and original-identity reconciliation remain necessary. These observations cannot lock future chain state. [Gateway regression](../../executor/gateway/gateway.test.mjs) · [Wallet regressions](../../market-client/wallet/exactTransport.test.mjs)

The dapp restores an existing origin-approved account on reload and consults the same origin-scoped permission after a connection timeout. An empty grant requires explicit approval. The dapp makes execution controls available only after completing both the capability check and the original intent history read. An unknown broadcast stays available for reconciliation. [Wallet connection](../../dapp/src/lib/psy.ts) · [History review](../../dapp/src/markets/walletHistoryReview.ts)

## Executor dispatch and recovery

The formal deterministic AMM adapter checks the original checkpoint interval before proof work, on reuse and before dispatch. The native broadcaster repeats the check after complete verification, before publishing its send intent. A pre-dispatch rejection can establish a known no-send only through a newly claimed directory. A competing process cannot write failure evidence into the first process's directory. For native no-send records the executor requires exclusive ownership and the original manifest hash. An ambiguous legacy record keeps the original request unresolved. Existing send intents take precedence. [Executor](../../executor/compactAdmissionAdapter.mjs) · [Native dispatch](../../amm/u124/vm-tests/src/compact_prepared.rs) · [Recovery regressions](../../executor/coreAmm.test.mjs)

The browser transport sends the original request JSON inside its RPC envelope. The native driver serializes the same typed transaction for RPC and archives the actual wire request separately. Do not compare the digest of the formatted prepared file to the digest of the wire envelope.

## Acceptance evidence

| Scope | Observed result |
| --- | --- |
| Historical staging settlement and ordinary SDK wallet claim | Input 1 A. Output and credit 0.949659475163118540 B. Settlement at 284719 and claim at 284743. Eight listed LP and swap receipts cost 8.000084 test PSY in total. |
| Historical expiry recovery | The vault returned the recovered 20 A and 20 B to the trader, who claimed them at 283685. |
| Current vault proof availability | At coordinator checkpoint 292938, the wallet's Realm 1 returned 32 siblings for account 1136000. Realm 0 returned “User tree proof not found for checkpoint_id 292938” for vault 570752. This was a public availability probe. |
| Final availability check at 23:09 Taipei time | Realm 0 remained at 290609, Realm 1 reported 293107 and the coordinator reported 293108. Both the vault and trader membership queries at 293108 returned proof-not-found. |
| Candidate native Executor | An isolated build using frozen Cargo-fingerprinted dependencies produced the native binary. Running its identity command on the AMM 58 policy reproduced the reviewed SD-key fingerprint and public key hash. The policy, canonical registry, SDK and client matched the scoped wallet. The host suite passed 68 tests. The native suite passed 12 tests and skipped two opt-in fixture cases. The clean Cargo build stopped at the disk budget. |
| Current unsigned close plan | The gateway read consumed nonce 3 at 290609. Realm 1 and the coordinator subsequently reported 292968. The 16-checkpoint plan was rejected with HTTP 409 and zero new plan records. |
| Browser and local serving path | The dedicated browser loaded the updated staging UI on port 5273. The served index SHA-256 matched the candidate. The gateway returned HTTP 200 for status, the reviewed registry hash and HTTP 409 for the stale close plan via the same origin. The existing wallet provider was present. The dapp showed Connect wallet. |
| Newly built ordinary wallet | Frozen SDK verified against all 472 distribution entries. Fixed verifier WASM and registry identities matched. Two local builds produced identical extension inventories. The new extension has not been installed or used to approve a transaction. |

[Receipts and asset deltas](evidence/STAG_AMM_58_E2E_20261202.json) · [Refund and recovery history](STAG_AMM_496_RECOVERY_20261201.md) · [Current gateway observation](evidence/STAG_AMM_58_PLAN_FRESHNESS_20261202.json) · [Wallet build and test evidence](evidence/STAG_AMM_58_WALLET_FRESHNESS_BUILD_20261202.json) · [Scoped UI build](evidence/STAG_AMM_58_UI_HISTORY_BUILD_20261202.json) · [Native Executor and final RPC observation](evidence/STAG_AMM_58_EXECUTOR_CANDIDATE_20261202.json)

## Outstanding acceptance

1. Realm 0 needs to serve the vault membership path at a common, sufficiently recent checkpoint. Re-read both Realm heads, the coordinator, and the vault proof. Recompute the plan with its original expiry rule.
2. Load and verify the candidate wallet in the dedicated profile while preserving the QA account and its original request history. Confirm origin approval for the staging dapp. Review and activate the new driver digest for fresh tasks. Preserve original driver identities and journals for any pending requests. Finish a clean release build with sufficient disk space before production distribution.
3. Close consumed order 3 using a fresh full UPS. Verify closure by exact included receipt before preparing a new order. Under the existing budget, verify the order, settlement, ordinary browser wallet claim, actual fee and final balance delta. Resolve unknown submissions only by their original identity.
4. Repeat failure recovery and sustained-operation acceptance for the activated candidate. The evidence above establishes no mainnet acceptance, new performance claim or cross-host exclusion guarantee.
