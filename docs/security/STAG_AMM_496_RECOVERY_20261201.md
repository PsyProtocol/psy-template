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
