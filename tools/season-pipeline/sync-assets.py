#!/usr/bin/env python3
"""Generate, install and verify the visual recognition asset manifest."""

import argparse
import hashlib
import json
import shutil
import tarfile
import tempfile
import urllib.request
import zipfile
from pathlib import Path
from urllib.parse import urlsplit


ROOT = Path(__file__).resolve().parents[2]
MANIFEST = ROOT / "assets" / "manifest.json"
RUNTIME = ROOT / "assets" / "runtime"
PATHS = sorted([
    "ban-avatars.bin",
    "model/ocr/det.onnx",
    "model/ocr/rec.onnx",
    "model/ocr/keys.txt",
    "garrison_board_refs.json",
    "garrison_maps.json",
    "covenant_bar_digits.json",
    "covenant_ids.json",
    *(f"field/tier-{tier}.png" for tier in range(1, 7)),
    "strategy_portraits.json",
    "sprite-model.onnx",
    "sprite-model-classes.json",
    "sprite-templates.bin.gz",
    "equipment.json",
    "operators.json",
    "strategies.json",
])


def fingerprint(path):
    digest = hashlib.sha256()
    size = 0
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
            size += len(chunk)
    return {"sha256": digest.hexdigest(), "size": size}


def read_manifest():
    manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
    if manifest.get("version") != 1 or sorted(manifest.get("files", {})) != PATHS:
        raise ValueError("Asset manifest does not match the required file list")
    return manifest["files"]


def verify(directory, files):
    errors = []
    for name, expected in files.items():
        try:
            actual = fingerprint(directory / name)
        except OSError as error:
            errors.append(str(error))
            continue
        if actual != expected:
            errors.append(f"Size or SHA-256 mismatch: {name}")
    if errors:
        raise ValueError("\n".join(errors))


def install(source, files):
    with tempfile.TemporaryDirectory(dir=RUNTIME.parent) as staging:
        staging = Path(staging)
        for name in files:
            target = staging / name
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(source / name, target)
        verify(staging, files)
        for name in files:
            target = RUNTIME / name
            target.parent.mkdir(parents=True, exist_ok=True)
            (staging / name).replace(target)
    verify(RUNTIME, files)


def unpack(archive, destination, files):
    # Match exact paths from a single common archive root and never extract other members.
    is_zip = zipfile.is_zipfile(archive)
    with (zipfile.ZipFile(archive) if is_zip else tarfile.open(archive)) as bundle:
        members = bundle.infolist() if is_zip else bundle.getmembers()
        regular = {}
        for entry in members:
            if not (not entry.is_dir() if is_zip else entry.isfile()):
                continue
            name = (entry.filename if is_zip else entry.name).removeprefix("./")
            regular.setdefault(name, []).append(entry)

        anchor = "garrison_board_refs.json"
        roots = sorted(
            name[:-len(anchor)] for name in regular
            if (name == anchor or name.endswith("/" + anchor))
            and all(name[:-len(anchor)] + path in regular for path in files)
        )
        if len(roots) != 1:
            raise ValueError("Archive must contain one complete set of runtime assets")
        prefix = roots[0]
        for name, expected in files.items():
            matches = regular[prefix + name]
            if len(matches) != 1:
                raise ValueError(f"Duplicate archive member: {name}")
            entry = matches[0]
            size = entry.file_size if is_zip else entry.size
            if size != expected["size"]:
                raise ValueError(f"Size mismatch in archive: {name}")
            target = destination / name
            target.parent.mkdir(parents=True, exist_ok=True)
            with (bundle.open(entry) if is_zip else bundle.extractfile(entry)) as source, target.open("wb") as output:
                shutil.copyfileobj(source, output)


def install_archive(location, files):
    with tempfile.TemporaryDirectory() as temp:
        work = Path(temp)
        if urlsplit(location).scheme.lower() in {"http", "https"}:
            archive = work / "download"
            with urllib.request.urlopen(location, timeout=60) as response, archive.open("wb") as output:
                shutil.copyfileobj(response, output)
        else:
            archive = Path(location)
        extracted = work / "extracted"
        unpack(archive, extracted, files)
        install(extracted, files)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    operation = parser.add_mutually_exclusive_group(required=True)
    operation.add_argument("--source", type=Path)
    operation.add_argument("--verify", action="store_true")
    operation.add_argument("--from-archive", metavar="URL_OR_PATH")
    parser.add_argument("--generate", action="store_true")
    args = parser.parse_args()
    if args.generate and args.source is None:
        parser.error("--generate requires --source")

    try:
        if args.generate:
            manifest = {"version": 1, "files": {name: fingerprint(args.source / name) for name in PATHS}}
            MANIFEST.parent.mkdir(parents=True, exist_ok=True)
            MANIFEST.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
            print(f"Generated manifest for {len(PATHS)} assets")
            return
        files = read_manifest()
        if args.source is not None:
            install(args.source, files)
        elif args.from_archive:
            install_archive(args.from_archive, files)
        else:
            verify(RUNTIME, files)
        print(f"Verified {len(files)} runtime assets")
    except (OSError, ValueError, tarfile.TarError, zipfile.BadZipFile) as error:
        parser.exit(1, f"{error}\n")


if __name__ == "__main__":
    main()
