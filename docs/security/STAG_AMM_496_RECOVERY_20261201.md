# Staging AMM 496 recovery

The existing AMM (496) and vault (1774672) use QA assets 56 and 57 and the frozen audit SDK build. The producer-order scanner now allows explicitly enrolled recovery from an expired plan. The regression covers missing enrollment, missing cancellation, and an eligible recovery without reselection.

| Confirmed operation | Checkpoint | Content hash |
| --- | ---: | --- |
| First recovery gas grant | 281499 | `a36c5ac5b6f1f5c764a8769d0547ca03c2162179aeee3a0cf34b4e9f6b1cc66f` |
| Cancel and enroll 1136000 | 281589 | `02e49019b1b5417544a81092c9a3a34d627f3353da046a83d918ff082ac4c2c3` |
| Vault gas claim | 281614 | `9ca3732fffda1dcced682cbc75f504881996386598b4979d20d10fb7c9ce38e0` |
| Funding refund to 1136000 | 281649 | `e8d13ba407da79f5988f103ac14d29f3bb1ba61a8d223821ee302538efac1511` |
| Ordinary wallet claim by 1136000 | 281678 | `e63fa55fcdf9ccf0375300fad95d3edec4227c19721e259d14f689520a4f46ca` |

The ordinary wallet claim received five of each QA asset from the refund and one base unit of each QA asset from the earlier activation return. It claimed 1.0001 PSY and paid 1.000008 PSY in network fees. Both vault broadcasts initially required exact-identity reconciliation. The second refund and fresh two-order seeded settlement were still pending at this observation.

The second wallet (1975680) enrolled at checkpoint 281695 (`50aaccefc91736120b40754f3992fdfe1ba7d866cd9e43407cd6ab0641f54f54`). The second grant was included at checkpoint 281714 (`d38ab53756f914f5143c740f8bfd4762a01e519c8c1504679c50fab0a905354a`) and the vault subsequently claimed it. The second refund was included at checkpoint 281798 (`08a27d429214b65dc1e871088c63624f34a10e7ad8dfb5461a968a4091eb3b2c`). The ordinary wallet observed five of each QA asset and 1.0001 PSY pending. Its claim stopped at wallet initialization with an RPC connection error before request creation or broadcast. Fresh staging Realm 0, Realm 1, and coordinator TLS checks failed. The sponsor retained 0.999589 PSY after the second grant. Reopening orders requires a separate, fully funded settlement and recovery budget.

After RPC recovered, the second ordinary wallet claim was included at checkpoint 282760 (`d44f24b3c61cbad40e9e4f824875d15866d3d29f721337617898d57c1737d952`). Wallet 1975680 claimed five of each QA FT and 1.0001 PSY, paying 1.000008 PSY. Both refund journeys are now confirmed.

Run `node executor/acceptance/previousCheckpointFeeReadiness.mjs <executor-config> 2 2` before reopening. The two settlement grants cover liquidity and swaps. The two recovery grants cover both owners if either stage must abort. The sponsor budget is 12.0012 PSY, including the four authorization fee caps. This read-only check covers the sponsor account. The ordinary wallet fees and order escrow are separate checks. At checkpoint 282748 the sponsor had 0.999589 PSY and all previous grant cursors agreed. The funding gap was 11.001611 PSY before any top-up or claim fees. No new orders were opened.

The separately approved 12.002 PSY top-up was confirmed against its exact account leaf and sponsor Outbox at checkpoint 282999. The sponsor claim was included at checkpoint 283040 (`2d8295df4af5bdfe222f2401cb5ea4edf0f3f44ea6d7f4a80e1e2e3743662950`). A prior claim attempt stopped at wallet initialization with an RPC connection error before request creation or broadcast. The sponsor balance was 12.001587 PSY, above the reserved 12.0012 PSY threshold. The next liquidity batch's 2.0002 PSY sponsorship was included at checkpoint 283074 (`e8c9d0ae42932136231c02dedb50b72a9d567afdbc821ca993425f3d96b412dd`) before the liquidity-order runner started.

The replacement liquidity orders, each for five units of assets 56 and 57, were included at checkpoints 283115 and 283138 with a shared expiry of 284104. The Executor scan at checkpoint 283140 proposed batch 1. The commit was not submitted. The deployed code fixes the draw at the commit proof context checkpoint plus one, and settlement requires the committed vault leaf at that draw. Historical observations for the same vault showed proof-to-inclusion gaps of 17, 13 and 21 checkpoints. The vault still had its prior leaf at proof checkpoint plus one in each case. These are observations of earlier operations, not a failed batch 1 transmission. Preserving the fixed draw rule and using a later authenticated draw would require a different contract version.

### Fixed draw broadcast guard

The Executor now checks the prepared commit's public UPS context checkpoint against a fresh observation, both during proof validation and at dispatch. It fails closed once the fixed draw checkpoint has been observed. The historical-source rejection reports the frozen draw and the observed vault context, and still follows the existing expiry path without selecting another seed. AMM and Curve route tests cover the original draw, late source rejection and expiry. The check cannot guarantee that a commit sent before the draw actually lands before it.

A viable successor should commit a specific future draw with a separate seal cutoff and prove the exact commitment is present in a finalized historical state at or before that cutoff. The settlement proof must authenticate the draw on the same chain instance and bind the same membership, round and entire permutation. A late or absent commitment must retire or refund the original orders under the existing recovery rules, without choosing another draw. The current SDK path for the deployed contract only supports the fixed next-checkpoint source. No staging fulfillment or successor bytecode acceptance is claimed here.

### Offline delayed draw candidate

The approved replacement was staged as a separate source generator. The AMM trial fixed the draw at proof-context checkpoint plus 64, with expiry strictly after the draw. The ordinary generator and current live selection were unchanged. The frozen compiler built 30 methods for QA assets 56 and 57. Source SHA-256 is `a7956e37fbefb429f13c231ac49c23a0c941febbe920fed3ebeab25ec5d703a4`. Compiled artifact SHA-256 is `db1c1beac3cb103ba6d2d3d1b094fe25c77ac977cedeafc7c53172447931e729`. The delay is an offline trial parameter. It provides no proof that the commitment was finalized before seed publication.

A live replacement requires an authenticated pre-draw commitment and a separate authenticated seed, bound to the same chain instance and fixed schedule in the complete settlement UPS. The current candidate has no live deployment, SD-key registration, or end-to-end settlement evidence.

The existing v13 accepted-seal stream provides reusable same-history constraints and synthetic complete UPS evidence. See [accepted seal and delayed draw](ACCEPTED_SEAL_DELAYED_DRAW_20261030.md). Its all-account source coverage is outside the selected-order AMM flow. Its evidence does not certify the deployed network or the compact delayed-draw candidate.

Two fresh staging transition proofs, 283404 and 283405, decoded losslessly under the frozen audit SDK. Both were rejected by the SDK-borrowed and application-owned fixed verifiers at the quotient-identity check. The local genesis control passed both verifier paths and does not authenticate canonical staging finality. [Public diagnostic summary](evidence/STAG_DELAYED_DRAW_CHECKPOINT_283404_283405.json). Before live replacement, the running proof producer needs to supply the exact public verifier-only data, common data, circuit fingerprint, reproducible build/feature and epoch configuration, and a canonical history anchor with a proof sample accepted by those resources. Current RPC seed reads alone cannot authorize this deployment.

### Deterministic staging alternative

Read-only reconciliation at checkpoint 283457 linked the original AMM 58 sponsor request to inclusion at 150072 (content hash `ff325248a21f7fd5e7565f55b1c59a3512b5a5d645bd24f92272842bcf1533e4`). The vault 570752 had not claimed the 2.0002 PSY sponsorship. At checkpoint 283462 the vault was active and idle with empty reserves, and its original liquidity order expired at 154077. The formal deterministic Executor scan at 283469 proposed batch 1 for the existing order. That batch can exercise expiry recovery, not add live liquidity. The original case's six-hour execution window elapsed. No sponsor replacement, order submission, or market mutation was performed during this reconciliation. AMM 496 has a separate vault, sponsorship and account state.

In the separately approved AMM 58 window, expired batch 1 was committed at 283558 (`5cb0888fbbd750525ae6d19ced0f7468365e31783220e687284544791c1ba351`). Its refund was included at 283660 (`c757d25462fa053b947faab43573ed19890d0a9ffc46a5c2146c6425eee1dc0f`). A fresh-state RPC read failed before refund dispatch. Explicit journal resume reused the saved proof and reconciled the original transmission. Wallet 1136000 claimed 20 units of each QA FT and 1.0001 PSY at 283685 (`bad23aab89abcb07512537f82622f5d4290325d8bd2c19fab3e292ffbb2bbd0b`), paying 1.000008 PSY in claim fees. These receipts cover refund recovery. A fresh liquidity settlement and swap are separate acceptance steps.

The fresh deterministic liquidity sponsorship was matched to its exact account leaf at checkpoint 284067. The issuer-to-vault Native Outbox sent cursor was 4.0004 PSY and the claimed cursor was 2.0002 PSY, leaving the expected 2.0002 PSY available for the next batch. The transaction index was unavailable during this comparison. The next LP input reused the recovered 20 units of each FT, bound the old closed-order transition and selected deadline 288165. Wallet initialization stopped with an RPC connection error before request creation or broadcast. Subsequent health checks on both realms, coordinator and index returned TLS failures. No second sponsorship or LP submission was sent.

### AMM 58 deterministic acceptance completed on December 2

The existing vault 570752 took the recovered 20 A and 20 B as liquidity. Batch 2 settled at 284599. A separate sponsor authorization funded swap batch 3 without replaying the liquidity sponsorship. Wallet 1136000 swapped 1 A for 0.949659475163118540 B. Settlement was included at 284719 and the ordinary SDK wallet claim at 284743. The claim receipt shows the exact output in the two-limb wallet balance delta. Pool reserves were verified after settlement as 21 A and 19.050340524836881460 B. The [compact evidence](evidence/STAG_AMM_58_E2E_20261202.json) lists the eight receipts of this continuation and their fees. The previous liquidity sponsorship and old-order recovery are outside that total. A bounded coordinator read failure occurred before the liquidity commit produced an UPS, and the original planned task was retried once. Both delayed settlement and claim receipts were reconciled by their original identities. This is a deterministic real staging trade and ordinary SDK wallet claim. Random ordering and browser wallet acceptance are separate gates.

### AMM 58 browser integration boundary

A fresh local Gateway registry used the actual AMM 58 ABI, policy, vault key and dependency pins. The Gateway readiness check now recognizes the audit SDK's reviewed numeric Native deployer schema. Snapshot network magic comparison uses exact integer equality across hexadecimal and decimal representations. Live readiness at checkpoint 284770 matched the pinned chain and reviewed dependencies. The market snapshot then stopped at `Missing reviewed field admission_epoch`. AMM 58 uses explicit selected orders, while the current UI snapshot and planner require the admission queue layout. The selected-order browser planner needs its own reviewed input and state projection, with the original contract and key checks retained. The old queue fields cannot be synthesized into an authorization. A market-specific wallet resource release and actual extension approval, broadcast and claim remain unverified.

The explicit selected-order UI now loads AMM 58 state without queue fields and distinguishes its order lifecycle in the account view. The unsigned planner has a separate selected-order route. It rejects queue consent and release, checks vault readiness and preserves exact nonce, deposit, recipient, fee, and dependency bindings. At checkpoint 284794 the real snapshot reported 21 A and 19.050340524836881460 B in reserves. Both QA FT issuers still had their administration flags set to active. The observation is displayed, while planning and wallet execution remain closed. The next release needs an authorized resolution of the actual asset administration state, then a reviewed extension-owned registry/WASM/verifier pack for the exact market and isolated wallet acceptance. No token administration action or browser transaction was sent. [Read-only evidence](evidence/STAG_AMM_58_BROWSER_READ_20261202.json).

The user approved permanent renunciation for QA FT 56 and 57. The issuer 1975680 executed the two reviewed calls atomically in one complete UPS. Both operations were included at checkpoint 284859. The exact receipt and fresh state confirm each token has mint authority zero, renunciation flag one, and unchanged 18 decimals. Network fees were 1.000003 PSY. No AMM, vault, SDK, or Node update was performed. [Compact evidence](evidence/STAG_QA_FT_56_57_RENOUNCE_20261202.json).

### AMM 58 wallet verifier export

The frozen audit SDK reproduced the compiled code, layout and function roots
for Native 0, QA FT 56 and 57, and AMM 58. The instance-specific verifier pack
covers 16 methods. Its SHA-256 and per-contract provenance are recorded in
[the export report](evidence/STAG_AMM_58_VERIFIER_EXPORT_20261202.json).
This export establishes resource provenance. Browser installation, complete UPS
verification in the extension, and a new wallet-originated trade and claim
still require acceptance. A live read-only check produced an unsigned
`close_swap_0` plan for the existing processed order at checkpoint 284870.

The locked audit-profile WASM build and sealed web binding succeeded. The
wallet installer from wallet-security-20261016 inspected the actual compiled
module and matched its embedded verifier digest against the AMM 58 pack and
the selected-order registry. See the [wallet release report](evidence/STAG_AMM_58_WALLET_RELEASE_20261202.json).
The build-only installer emitted a fresh release module. Extension activation
and browser-originated settlement remain pending.

The scoped wallet vendor build now accepts one explicitly reviewed registry.
The AMM 58 export passed the vendor byte checks and the wallet installer
inspected the exact verifier WASM against that export. The scoped static
release was wired into a fresh wallet source snapshot. The frozen wallet SDK
guard found the expected package/compiler metadata but the local audit package
was missing its browser distribution. The nearest complete local distribution
matched 458 of 472 pinned members and was excluded. See the
[scoped release manifest](evidence/STAG_AMM_58_SCOPED_WALLET_20261202.json).
No extension payment was initiated, and no new close, swap, settlement or
claim receipt was generated.

The browser SDK was rebuilt from the frozen audit SDK and compiler commits
with Node.js 24.22.1, pnpm 10.17.0, Go 1.22.3, Rust nightly 2025-09-20 and
WASI SDK 27 in an isolated workspace. The prover WASM and wrapper hashes
match the reviewed distribution. Of 472 distribution files, 470 match.
The two remaining compiler wrappers embed WASM with a different hash even
though the compiler provenance and SDK package metadata match. The rebuilt
compiler binary contains absolute local source paths, a potential source of
the mismatch. The original compiler build paths and flags or exact archived
compiler wrappers are still needed to close the integrity check. See the
[per-file mismatch report](evidence/STAG_FROZEN_BROWSER_SDK_REBUILD_20261202.json).
The wallet build gate remains closed. No browser wallet was loaded and no
close, order, settlement or claim was broadcast.

The original browser build script was recovered from local reflog commit
`6e3648b4`. Its SHA-256
`310bccc58eda4807d88786e59eda5902c3c3468fbb5996b2c0a49c0a5b72dddf`
matches the pre-existing migration index. The historical workspace paths,
WASI archive bytes, SDK/compiler commits and recorded build settings were
used in a second successful rebuild. The two compiler wrapper hashes changed
relative to the first rebuild, yet still differ from the frozen manifest.
All 470 other files match. The wallet's unmodified SDK guard rejected the
distribution. See the [original-path rebuild comparison](evidence/STAG_FROZEN_BROWSER_SDK_ORIGINAL_PATH_20261202.json).

The AMM 58 gateway observed checkpoint 285236 for user 1136000. Order nonce
3 equals the vault consumed marker, and the order record is still open.
The dedicated browser displayed the reviewed AMM 58 deployment. No extension
installation, close, order, settlement or claim occurred in this attempt.

The archived QA wallet worker supplied the original compiler WASM. The
[recovery tool](../../market-client/wallet/native/recoverCompilerBytes.py)
reconstructs the two module wrappers only when both digests match the frozen
wallet manifest. Comparison with the original-path rebuild found differences
in eight of 4,050 function bodies in the WASM code section. All other
sections match, isolating the residual mismatch to emitted code. The exact
historical code-generation input responsible for those eight differences
was not established.

Both the source package and the wallet's installed package passed all 472
distribution checks. The staging extension built with the exact AMM 58
verification WASM. Two historical test-only importers in the isolated
wallet snapshot were pointed at the preserved historical fixture so they
did not read the single-market staging registry as a dual-registry fixture.
The verification and transaction sources were not changed for this build.
See the [recovery report](evidence/STAG_FROZEN_BROWSER_SDK_RECOVERED_20261202.json).
Extension loading and live transactions remain pending.

### Staging wallet version and browser acceptance, December 2

The local staging distribution archive declares version 0.4.45. The reviewed
AMM 58 unpacked candidate declares 0.4.25. Its JavaScript includes the
market preparation entry point, verifier asset reference and vault 570752.
A literal search of the 0.4.45 archive's JavaScript did not find those three
markers. Compatibility of that distribution with this flow is unverified.
The dedicated extension manager still showed an empty extension list.
No wallet close, order, settlement or claim was submitted in this check.

The approval policy, chain guard, exact transport, commitment recovery and
vendor reproducibility suites reported 33 passing and one skipped case.
The skipped case exercises a preserved complete UPS fixture. These results
cover local regression checks only. Browser approval and chain receipts
remain outstanding.

The AMM 58 browser acceptance retry restored the reviewed local UI and
read-only gateway. The staging snapshot at checkpoint 290585 returned
wallet 1136000's swap order nonce 3, vault 570752 and deadline 288722.
The same-origin UI proxy subsequently returned consumed marker 3 and batch
phase 3 at checkpoint 290591. The dedicated browser's extension list was
empty. A UI tab reload also timed out after 15 seconds. The wallet close,
new order, settlement and claim were not broadcast in this retry.

The dedicated extension manager subsequently displayed Psy 0.4.25 enabled.
After restoring the local UI and reviewed gateway, the swap page exposed
the Psy provider. One Connect wallet action left the page displaying
Connecting. No user identity was returned during observation. The gateway
at checkpoint 290609 returned order nonce 3 and consumed marker 3 for
wallet 1136000. No close, order, settlement or claim was sent.

The installed extension's own popup displayed its initial wallet setup
screen (Create new wallet / Import existing wallet). The market page still
showed Connecting. The dedicated profile therefore requires provisioning
of the existing QA identity before it can approve a connection. No
wallet was created or imported and no financial request was issued.

The dedicated Psy 0.4.25 extension restored the existing trader via its
private-key import form after the JSON file read stalled before the account
type dialog. The public key hash matched the recorded trader registration.
The ordinary wallet then displayed Psy-01136000 and its Add Password dialog.
The dapp requested a connection and remained pending during observation.
No new order, close, settlement or claim receipt was produced.

The dapp reported "Approval timed out" for the previous connection attempt.
The dedicated extension continued to display Psy-01136000 and Add Password.
At observed checkpoint 290609 the reviewed gateway rejected a diagnostic
close plan with amount strings "0". With both unused amounts empty, the
production client independently recomputed unsigned plan
fb11099f07b55fc4b4c9326bf1cc0d3cc74e8e5b3864069083492691a51a2cf9.
Its only call was contract 58, close_swap_0, with no arguments. The fee
ceiling was 2 test PSY, not a measured fee. This read did not establish
checkpoint advancement. No UPS was signed or broadcast by this check.

Concurrent direct staging reads of psy_get_latest_l2_block_state returned
checkpoint 290609 on Realm 0 and 290961 on both Realm 1 and the coordinator.
Realm 0 was 352 checkpoints behind in this sample. The dapp still showed
Connecting and the restored wallet still displayed its password setup.
No repeat approval request, signature or broadcast was initiated.

A subsequent direct probe found Realm 0 at 290609 and both Realm 1 and
the coordinator at 291003. Vault 570752 leaf data returned nonce 7 at
both queried checkpoints. At 291003 Realm 0 rejected
psy_get_user_tree_merkle_proof with -32001, "User tree proof not found
for checkpoint_id 291003", while the coordinator returned 12 siblings.
At 290609 Realm 0 returned 32 siblings and the coordinator returned 12,
with matching advertised global roots. These are availability and root
comparisons only. The wallet password prompt had cleared, and the market
page still showed Connecting. No transaction was submitted.

### AMM 58 release candidate

The [release review](AMM_58_RELEASE_REVIEW_20261202.md) records the
checkpoint expiry correction, wallet history and authorization changes,
byte-identical contract generation, scoped builds, and outstanding live
acceptance. The updated local staging gateway refuses the expired close
plan before publication. The previous successful ordinary SDK claim remains
the latest confirmed swap payout in this review.
