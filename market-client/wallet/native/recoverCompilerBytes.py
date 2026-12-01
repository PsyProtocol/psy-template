"""Recover the browser compiler from a locally archived SDK worker."""
import argparse
import base64
import hashlib
import json
import re
from pathlib import Path

CHUNK_SIZE = 65536
LITERAL = rb"""["']([A-Za-z0-9+/=]+)["']"""
ARRAY = re.compile(rb"""["']AGFzb[A-Za-z0-9+/=]+["'](?:\s*,\s*""" + LITERAL + rb")*")
TEMPLATE = re.compile(rb"(?<=const base64Chunks = \[).*?(?=\];)", re.S)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def recover(worker, template_dir, expected):
    if worker.stat().st_size > 128 * 1024 * 1024:
        raise ValueError("Worker exceeds the recovery input limit")
    templates = {}
    for extension in ("cjs", "mjs"):
        path = template_dir / f"wasm-binary.{extension}"
        template = path.read_bytes()
        if len(TEMPLATE.findall(template)) != 1:
            raise ValueError(f"Expected one compiler byte array in {path.name}")
        templates[path.name] = template

    for match in ARRAY.finditer(worker.read_bytes()):
        encoded = b"".join(re.findall(LITERAL, match.group()))
        if not 2_000_000 < len(encoded) < 12_000_000:
            continue
        try:
            wasm = base64.b64decode(encoded, validate=True)
        except ValueError:
            continue
        if not wasm.startswith(b"\0asm\x01\0\0\0"):
            continue
        canonical = base64.b64encode(wasm)
        body = b"\n" + b"".join(
            b'    "' + canonical[offset : offset + CHUNK_SIZE] + b'",\n'
            for offset in range(0, len(canonical), CHUNK_SIZE)
        )
        wrappers = {
            name: TEMPLATE.sub(lambda _: body, template, count=1)
            for name, template in templates.items()
        }
        if all(sha(data) == expected["local-web-compiler/" + name]
               for name, data in wrappers.items()):
            return wasm, wrappers
    raise ValueError("No compiler candidate matched both frozen module digests")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("worker", "template_dir", "manifest", "output"):
        parser.add_argument(name, type=Path)
    args = parser.parse_args()
    expected = json.loads(args.manifest.read_text())["distSha256"]
    wasm, wrappers = recover(args.worker, args.template_dir, expected)
    args.output.mkdir()
    for name, data in {"psy_compiler_bg.wasm": wasm, **wrappers}.items():
        (args.output / name).write_bytes(data)
    print(json.dumps({"compilerWasmSha256": sha(wasm), "matchedWrappers": sorted(wrappers)}))


if __name__ == "__main__":
    main()
