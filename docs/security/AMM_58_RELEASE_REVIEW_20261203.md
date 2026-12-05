# AMM 58 release review, 3 December 2026

The deterministic staging AMM at contract 58 uses vault 570752 and QA assets 56 and 57. A historical swap debited 1 A and credited ordinary wallet 1136000 with 0.949659475163118540 B. The ordinary browser journey for the updated release remains open. [Original receipts and balances](evidence/STAG_AMM_58_E2E_20261202.json)

## Contract and chain identity

A rebuild with the frozen compiler produced the original compiled artifact, including the same bytecode. After allocation, all six release files matched their accepted digests. Release packaging now requires the included deployment receipt and checks the allocated contract, issuer and observation checkpoint. [Build and deployment record](evidence/STAG_AMM_58_REPRODUCIBLE_BUILD_20261203.json)

The gateway now checks the reviewed checkpoint-one root against the coordinator and both configured Realm readers before and after collecting account state. For the selected-order AMM it also validates the complete live dependency leaves against the SD-key policy, including deployer identity. The Executor checks the same chain pin when binding this market. Exact reconciliation checks the coordinator and account Realm before scanning and again before reporting inclusion. A mismatch or unavailable identity keeps the original request unresolved. These RPC checks identify the configured chain. Consensus finality and full UPS verification require their own evidence. [Gateway](../../executor/gateway/adapter.mjs) · [Exact receipt reader](../../executor/chainReceipts.mjs)

At checkpoint 293718 all three heads agreed. Both registered keys passed native Merkle verification against the checkpoint tree root returned by the coordinator. The contracts for native fees, both assets and the AMM matched their reviewed roots. The first membership read failed during TLS verification with the local Python trust store. A second read using system TLS verification succeeded. [Endpoint observations](evidence/STAG_AMM_58_CHAIN_IDENTITY_20261203.json) · [First read](evidence/STAG_AMM_58_REGISTRATION_MEMBERSHIP_20261203.json) · [Verified membership](evidence/STAG_AMM_58_REGISTRATION_MEMBERSHIP_RECHECK_20261203.json)

A loopback instance of the updated public gateway produced an unsigned plan for closing consumed order 3. Its only call was `58.close_swap_0`, with a 2 test PSY fee cap. Its checkpoint window was 293751 through 293767. The browser must obtain a fresh plan for approval. The exact receipt reader independently recovered the original settlement at 284719 and ordinary SDK claim at 284743 with their original content hashes. [Unsigned plan](evidence/STAG_AMM_58_CHAIN_BOUND_PLAN_20261203.json) · [Receipt reconciliation](evidence/STAG_AMM_58_EXACT_RECEIPT_RECHECK_20261203.json)

The manifest-pinned native verifier also reverified the two original full Endcap proofs offline. Recomputing the content hashes from the archived wire requests matched the included receipts. The original settlement manifest bound six calls plus the signature step to the SD-key and session. The claim archive includes the approved FT 57 claim, actor/session membership and credit. This replay did not independently reproduce the ordinary claim's full call-stack transcript. [Exact UPS replay and call evidence](evidence/STAG_AMM_58_SETTLE_CLAIM_REPLAY_20261203.json)

## Native Executor candidate

The locked offline release build completed in 925.899 seconds after the Go module cache was populated with its pinned and checksummed dependency. A second application compilation at the same path produced identical executable bytes. The sealed executable reproduced the reviewed vault key identity. Twelve native tests passed and two optional fixture tests were skipped. The recorded duration measures compilation. This candidate still requires a live browser-driven staging run and recovery acceptance. [Build instructions](AMM_58_NATIVE_BUILD_20261203.md) · [Build, digest and identity evidence](evidence/STAG_AMM_58_NATIVE_CLEAN_BUILD_20261203.json)

## Ordinary browser wallet

The dedicated profile loaded the reviewed candidate under its existing extension ID. Its transport digest and scoped registry matched the release. Account 1136000 remained available. The dapp issued one site connection request and the extension opened its approval window. At the recorded observation the request had produced zero signatures and broadcasts. After the origin grant the wallet must read the original account history before showing execution controls. [Running extension record](evidence/STAG_AMM_58_BROWSER_EXTENSION_20261203.json)

The acceptance budget covers a maximum of one new swap of 1 QA A, six UPS and 18 test PSY in network fees. It includes closure of order 3, a bounded new sponsorship if required, and an ordinary wallet claim. Each unknown outcome is reconciled under its original identity. Remaining evidence includes the browser-approved close, order, settlement, claim and balance delta from the new journey. [Budget and stop conditions](evidence/STAG_AMM_58_BROWSER_JOURNEY_BUDGET_20261203.json)

### Scoped transport amendment

The ordinary-wallet transport now checks the coordinator and every configured Realm against the reviewed checkpoint-one root at the beginning and end of its dispatch preflight. The wallet completes these network reads after user approval and before persisting its one-send intent. The next network call after persistence is the exact submission. Reconciliation checks the same chain identity around original-receipt discovery and includes the coordinator in the common checkpoint. A changed Realm during preflight leaves the entry prepared. A lost submission response retains the original unresolved entry and account occupation. The wallet and staged-journal regression selection passed 92 cases, with one optional private-FT fixture skipped. [Transport](../../market-client/wallet/exactTransport.mjs) · [Dispatch and journal regression](../../market-client/wallet/exactTransport.test.mjs)

The separate amendment package includes the updated AMM order planner and transport. The source and installed SDK distributions each matched all 472 frozen entries. The verifier WASM, verifier pack and scoped registry matched the installed candidate. The complete extension inventory changed from `47a35253…ff31` to `954adbd7…6faf`. The original installed profile and pending origin request were preserved. Activating the amendment requires retaining the profile's account and journal and verifying the new running transport digest. [Offline release and inventories](evidence/STAG_AMM_58_SCOPED_WALLET_BUILD_20261203.json)

## Processed orders in the AMM client

The wallet account retained swap order 3 after settlement. The original client could still offer a fee-bearing cancellation because the owner record remains populated until explicit closure. The planner and account view now compare the order nonce with the vault's consumed cursor before offering cancellation or admission. A public staging check read both as 3 at checkpoint 293839. The gateway refused the redundant request before writing a plan. The same account remained eligible for `close_swap_0`. Claim availability continues to depend on the exact outstanding Outbox balance. [Staging observation](evidence/STAG_AMM_58_CONSUMED_ORDER_20261203.json)

The dapp also clears its connection timeout message when the provider delivers a valid late account grant. Empty and malformed responses leave the account disconnected. A fresh scoped UI build passed type checking and 34 focused regressions for the planner, account projection, provider and connection lifecycle. The build has the registry for AMM 58. The browser profile still needs the live transaction acceptance described above. [UI build and digests](evidence/STAG_AMM_58_ORDER_ACTION_UI_BUILD_20261203.json)

## Regressions

The local Node 24.20 run passed the 96 selected Executor, exact receipt, gateway and plan cases with the provisional Executor fixture. The release build and gateway run with the allocated AMM fixture passed 19 cases, some of which overlap. The two fixture directories serve different asset identities. Earlier local invocations selected the wrong fixture or the default runtime without the required Web Crypto global. The final runs used the existing supported runtime and the fixtures named below.

```sh
CORE_AMM_BUILD=../stag-amm-live-20261116-v1/provisional-core-v1 node --test executor/chainReceipts.test.mjs executor/gateway/*.test.mjs market-client/ammPlan.test.mjs executor/coreAmm.test.mjs
CORE_AMM_BUILD=../amm58-frozen-compiler-rebuild-yChaYX/release node --test amm/u124/core-build.test.mjs executor/gateway/gateway.test.mjs
```

The current acceptance scope is deterministic settlement of explicitly selected orders. Production release still requires live browser acceptance and recovery under the candidate. The available sample does not establish a performance distribution or cross-host coordination. [Prior acceptance and limits](AMM_58_RELEASE_REVIEW_20261202.md)

## Ordinary wallet preflight, 5 December 2026

At checkpoint 317895, wallet 1136000 held 74 QA A, 75.949659475163118540 QA B and 31.999413 test PSY. Order 3 was still present in the wallet, and vault 570752 had consumed nonce 3. All three claimable balances were zero. The eligible close plan contained one call to `58.close_swap_0`. The prior sponsor grant was fully consumed. Its recorded successor is conditional on a new order and a fresh check of both sponsorship cursors. [Staging balances, identities and budget](evidence/STAG_AMM_58_BROWSER_PREFLIGHT_20261205.json)

The Executor used the sealed driver and original journal for a read-only scan. It found no work in batch 3. The reviewed UI served all eight expected files. At the start of this visit the site had no connected wallet account. The installed extension opened its site permission prompt. At handoff, the amendment was still staged on disk and the browser had submitted zero transactions. The historical SDK claim remains the last evidenced credit. [Browser and Executor observations](evidence/STAG_AMM_58_BROWSER_JOURNEY_START_20261205.json)

## Order closure and original-request recovery, 5 December 2026

At checkpoint 318120 the three staging readers agreed on the chain and the scoped gateway checked the registered dependencies. Wallet 1136000 still held order 3. The vault had consumed it, all deposits were accounted for and there were zero outstanding claims. The account view and planner now use the same closure conditions. A replay through the scoped React component offered closure on that observation and disabled it after the snapshot expired. The dated snapshot and rendered controls are reproducible release evidence. The new UI build is staged for browser acceptance. [Gateway observation](evidence/STAG_AMM_58_LOOPBACK_SNAPSHOT_CP318120_20261205.json) · [UI build, test commands and observed controls](evidence/STAG_AMM_58_CLOSURE_RELEASE_20261205.json)

Before submitting a preparation to the extension, the client now rereads the account history visible to the site. It returns the exact existing preparation for the approved record and directs the user to recovery if a different record occupies the account. Ambiguous or malformed history stops preparation. The extension retains ownership of the account lock, verification, user approval and exact broadcast. The Executor now rejects duplicate keys in operator-selected or resumed task files before it loads the live execution configuration. These changes have local regression coverage. They still require real extension acceptance. [Wallet client](../../market-client/marketWallet.mjs) · [Executor intent reader](../../executor/taskIntent.mjs)

## Reconciliation of the original single-order wallet credit

The archived settlement at 284719 increased the recipient's QA-B Outbox by 949659475163118540 base units. The ordinary SDK claim at 284743 advanced the claim cursor over exactly that interval and raised wallet 1136000's balance from 75 to 75.949659475163118540 QA-B. The historical readback covers the checkpoint immediately before and after each operation. The verifier checks the AMM quote, reserve changes, vault balances, reviewed calls, receipt slot updates, account nonces and wallet balance. It reports the amounts attributable to earlier and later transfers separately when a token claim aggregates multiple transfers. Both were zero for order 3. The recorded chain observations and archived request pins can be checked offline with the command below. Merkle membership, proof verification and browser execution have separate evidence requirements. [Observed state and included receipts](evidence/STAG_AMM_58_SWAP_ACCOUNTING_20261205.json) · [Verifier](../../executor/acceptance/ammSwapAccounting.mjs)

```sh
node executor/acceptance/ammSwapAccounting.mjs \
  docs/security/evidence/STAG_AMM_58_SWAP_ACCOUNTING_20261205.json \
  docs/security/evidence/STAG_AMM_58_SETTLE_CLAIM_REPLAY_20261203.json
```

Release acceptance remains open for the dedicated browser wallet. The next operations are a fresh account history check after the site connection grant, confirmation of the installed release, closure of order 3, and one newly approved swap through settlement and wallet credit within the existing staging budget. This review added no signatures or broadcasts.
