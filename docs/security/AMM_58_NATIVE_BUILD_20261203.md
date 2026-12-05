# Reproducing the AMM 58 native Executor candidate

The driver targets the staging AMM 58 policy and vault 570752. The original two asset IDs are 56 and 57. A release operator needs the exact frozen source tree, public staging configuration and reviewed registry for that instance. The [December 2 candidate record](evidence/STAG_AMM_58_EXECUTOR_CANDIDATE_20261202.json) pins the registry, policy and SD-key identity.

The clean locked build completed in 925.899 seconds. A second Cargo compilation of the application binary with the same source, toolchain, dependency outputs and paths reproduced all 65,425,968 bytes. The isolated sealed copy passed the Executor mode and digest check and returned the archived market identity. The native suite passed 12 default tests and left two opt-in tests skipped. [Clean build and seal record](evidence/STAG_AMM_58_NATIVE_CLEAN_BUILD_20261203.json)

## Prepare private build caches

The frozen Go verifier build writes `libg16verifier.a` and its header inside the verifier's Cargo checkout. Use a private, writable `CARGO_HOME` with the pinned Cargo registry and Git checkouts, a private `GOMODCACHE`, and an empty private `GOCACHE`. The local verification used APFS copy-on-write copies of the Cargo registry, Cargo Git cache, and Go module cache. It removed the two generated verifier files from the private copy before compilation. Keep the shared source checkouts intact.

For an incomplete Go cache, hydrate before the offline build. On the recorded macOS host the pinned verifier checkout was `$CARGO_HOME/git/checkouts/gnark-plonky2-verifier-2876d9ecb8985081/7831c52`. Set `GNARK` to the corresponding private path. These commands check the original Go manifest before using its locked versions.

```sh
: "${CARGO_HOME:?set a private Cargo home}" "${GOMODCACHE:?set a private module cache}" "${GOCACHE:?set a private Go build cache}"
export CARGO_HOME GOMODCACHE GOCACHE
export GOFLAGS=-mod=readonly GOTOOLCHAIN=local
test "$(git -C "$GNARK" rev-parse HEAD)" = \
  7831c5216f7bc94619af7ee56b22243c08696976 || exit 1
(
  cd "$GNARK" || exit 1
  test "$(shasum -a 256 go.mod | cut -d' ' -f1)" = \
    a2c1fa8f4ba9d954a20830bf4420bc4208ca533f570db8fd9db022d91012a720 || exit 1
  test "$(shasum -a 256 go.sum | cut -d' ' -f1)" = \
    16b4ce81f9598b47e6f0f3bb8ca75fe97280fdc24551f4bad2d562b28b4fab46 || exit 1
  GOPROXY=https://proxy.golang.org go mod download \
    github.com/GopherJ/gnark-ignition-verifier@v0.0.0-20240415111943-ecb54c32e4bb &&
  GOPROXY=https://proxy.golang.org go list -m all > /dev/null &&
  GOPROXY=off go list -deps ./cmd > /dev/null &&
  GOPROXY=off go mod verify &&
  git diff --exit-code HEAD -- go.mod go.sum
) || exit 1
```

## Build from the locked sources

Run from the application repository at `c5b5c4088552121ec7552f0fe48a7e1532d8b8a9`. Set `FROZEN_SOURCE` to the tree containing `psy-sdk` and `psy-node`, `PSY_CONFIG_PATH` to the archived public staging configuration, and `REVIEWED_DIR` to the original reviewed directory containing `58-policy.json` and `registry.json`. Use absolute paths. The host needs the frozen Rust toolchain, local Cargo and Go dependency caches, and a compatible native toolchain. The recorded build host used Apple arm64, two Cargo jobs, two Rayon threads and Go 1.26 from Homebrew.

```sh
export PSY_CONFIG_PATH FROZEN_SOURCE REVIEWED_DIR
export WORK="$(mktemp -d)"
export CARGO_TARGET_DIR="$WORK/target"
export CARGO_NET_OFFLINE=true CARGO_INCREMENTAL=0 CARGO_BUILD_JOBS=2
export PSY_NETWORK=testnet PSY_MARKET_TESTNET_PROFILE=sdk-audit-20261102-v1
export RAYON_NUM_THREADS=2 GOPROXY=off GOTOOLCHAIN=local
unset RUSTFLAGS CARGO_ENCODED_RUSTFLAGS RUSTC_WRAPPER RUSTC_WORKSPACE_WRAPPER

test "$(shasum -a 256 "$PSY_CONFIG_PATH" | cut -d' ' -f1)" = \
  9145d2ab20c113cb1d40920eb3334413c51cd451823e0f5766ff214aa0775b43 || exit 1
python3 -B batching/dependencies/prepare_selected_application.py \
  --source "$FROZEN_SOURCE" --out "$WORK/application" > "$WORK/preparation.json" || exit 1
(
  cd "$WORK/application" || exit 1
  cargo +nightly-2025-09-20 build --offline --locked --release \
    --features sdk-audit-v1 --bin compact_market_wallet &&
  cargo +nightly-2025-09-20 test --offline --locked --release \
    --features sdk-audit-v1 --bin compact_market_wallet
) || exit 1
export DRIVER="$CARGO_TARGET_DIR/release/compact_market_wallet"
shasum -a 256 "$DRIVER"
"$DRIVER" identity "$REVIEWED_DIR/58-policy.json" > "$WORK/identity.json" || exit 1
```

Verify the candidate output against the independent archived identity and the canonical registry used by the wallet.

```sh
node --input-type=module <<'JS'
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { canonical } from './market-client/protocol.mjs';

const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const json = async path => JSON.parse(await readFile(path, 'utf8'));
const reference = await json('docs/security/evidence/STAG_AMM_58_EXECUTOR_CANDIDATE_20261202.json');
const registry = await json(join(process.env.REVIEWED_DIR, 'registry.json'));
const candidate = await json(join(process.env.WORK, 'identity.json'));
assert.equal(hash(canonical(registry)), reference.canonicalRegistrySha256);
const matches = registry.markets.filter(m => m.marketId === 58 && m.vaultId === 570752);
assert.equal(matches.length, 1);
assert.equal(hash(await readFile(join(process.env.REVIEWED_DIR, '58-policy.json'))), reference.policySha256);
assert.equal(matches[0].policySha256, reference.policySha256);
assert.deepEqual(candidate, reference.identity);
assert.equal(candidate.fingerprint, matches[0].fingerprint);
assert.equal(candidate.publicKeyHash, matches[0].publicKeyHash);
console.log('Bound policy, key, SDK release and canonical registry matched.');
JS
```

The source verifier records each original application file hash in `APPLICATION.json`. The staged manifest rewrites local paths to the verified freeze. Machine paths and compiler/linker flags can affect the executable digest. Approve and pin the actual distributed executable digest following review. Keep any pending requests tied to their original sealed driver and manifest. Current chain identity, a fresh full UPS and wallet acceptance require their own evidence.
