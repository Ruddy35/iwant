"""Pack and verify the Telegram deployment inputs using the Python standard library."""
import gzip
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile

TAG = r"v(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)"
SHA = r"[0-9a-f]{40}"
ASSET = "wishlist-cloud.tar.gz"
BUNNY_STATIC = "iwant-bunny-static.tar.gz"
BUNNY_MANIFEST = "iwant-bunny.json"


def require(ok, message):
    if not ok:
        raise ValueError(message)


def path_allowed(name):
    parts = PurePosixPath(name).parts
    if not parts or name != "/".join(parts) or any(p.startswith(".") for p in parts):
        return False
    if not re.fullmatch(r"[A-Za-z0-9_@+./-]+", name) or name.startswith("/"):
        return False
    if name in ("tgcloud.jsonc", "tgcloud/schema.js"):
        return True
    if len(parts) >= 2 and parts[0] == "dist":
        return True
    return (len(parts) >= 3 and parts[:2] in (("tgcloud", "endpoints"), ("tgcloud", "lib"), ("tgcloud", "handlers"))
            and name.endswith(".js"))


def identity(root, version, sha):
    require(re.fullmatch(SHA, sha), "Expected a full lowercase Git commit SHA")
    metadata = json.loads((root / "dist/release.json").read_bytes())
    require(metadata["commit"] == sha and metadata["version"] == version and metadata["api"] == 1,
            "Artifact build identity does not match version, SHA or API contract")
    for name in ("dist/index.html", "tgcloud/schema.js", "tgcloud.jsonc"):
        require((root / name).is_file(), f"Missing required release file {name}")


def pack(root, dest, version, sha):
    identity(root, version, sha)
    paths = [root / "tgcloud.jsonc", *(root / "tgcloud").rglob("*"), *(root / "dist").rglob("*")]
    write_archive(root, paths, dest)


def static_identity(root, version, sha):
    require(re.fullmatch(SHA, sha), "Expected a full lowercase Git commit SHA")
    metadata = json.loads((root / "dist/release.json").read_bytes())
    require(metadata == {"version": version, "commit": sha, "api": 1}, "Static artifact identity mismatch")
    require((root / "dist/index.html").is_file(), "Missing static entry document")


def pack_static(root, dest, version, sha):
    static_identity(root, version, sha)
    write_archive(root, (root / "dist").rglob("*"), dest)


def write_archive(root, paths, dest):
    with dest.open("wb") as raw, gzip.GzipFile(filename="", fileobj=raw, mode="wb", mtime=0) as compressed:
        with tarfile.open(fileobj=compressed, mode="w", format=tarfile.USTAR_FORMAT) as archive:
            for path in sorted(paths):
                require(not path.is_symlink(), "Release inputs contain a symlink")
                if path.is_dir():
                    continue
                name = path.relative_to(root).as_posix()
                if name == "tgcloud/.wishlist-generated":
                    continue
                require(path_allowed(name) and path.is_file(), f"Unexpected release input {name}")
                entry = tarfile.TarInfo(name)
                entry.size = path.stat().st_size
                entry.mode = 0o644
                with path.open("rb") as data:
                    archive.addfile(entry, data)


def unpack(src, root, static_only=False):
    root.mkdir(parents=True, exist_ok=False)
    with tarfile.open(src, "r:gz") as archive:
        for entry in archive:
            require(entry.isfile() and path_allowed(entry.name) and (not static_only or entry.name.startswith("dist/")),
                    "Unexpected release archive entry")
            path = root / entry.name
            path.parent.mkdir(parents=True, exist_ok=True)
            with archive.extractfile(entry) as data, path.open("xb") as target:
                shutil.copyfileobj(data, target)


def run(*args):
    return subprocess.check_output(args, text=True).strip()


def published_release(tag, expected_sha=None):
    require(re.fullmatch(TAG, tag), "Expected a stable vMAJOR.MINOR.PATCH release tag")
    sha = run("git", "rev-parse", "--verify", f"refs/tags/{tag}^{{commit}}")
    require(re.fullmatch(SHA, sha) and (expected_sha is None or expected_sha == sha), "Release tag SHA mismatch")
    subprocess.run(["git", "merge-base", "--is-ancestor", sha, "HEAD"], check=True)
    repo = os.environ["GITHUB_REPOSITORY"]
    release = json.loads(run("gh", "api", f"repos/{repo}/releases/tags/{tag}"))
    require(release["tag_name"] == tag and not release["draft"] and not release["prerelease"],
            "Expected a published stable release")
    require(release.get("immutable") is True, "Enable immutable releases before publishing production artifacts")
    return repo, sha, release


def download_asset(repo, release, name, path):
    assets = [asset for asset in release["assets"] if asset["name"] == name and asset["state"] == "uploaded"]
    require(len(assets) == 1, "Missing or duplicate deployment artifact")
    digest = assets[0]["digest"]
    require(re.fullmatch(r"sha256:[0-9a-f]{64}", digest or ""), "Missing GitHub release asset digest")
    with path.open("xb") as output:
        subprocess.run(["gh", "api", "-H", "Accept: application/octet-stream",
                        f"repos/{repo}/releases/assets/{int(assets[0]['id'])}"], stdout=output, check=True)
    require(digest == "sha256:" + hashlib.sha256(path.read_bytes()).hexdigest(), "Release checksum mismatch")
    return digest


def download(tag, dest, expected_sha=None):
    repo, sha, release = published_release(tag, expected_sha)
    with tempfile.TemporaryDirectory() as folder:
        archive = Path(folder) / ASSET
        digest = download_asset(repo, release, ASSET, archive)
        unpack(archive, dest)
    identity(dest, tag.removeprefix("v"), sha)
    print(f"Verified {tag} at {sha} ({digest})")


def download_bunny(tag, dest, expected_sha=None):
    repo, sha, release = published_release(tag, expected_sha)
    version = tag.removeprefix("v")
    with tempfile.TemporaryDirectory() as folder:
        archive = Path(folder) / BUNNY_STATIC
        manifest = Path(folder) / BUNNY_MANIFEST
        digest = download_asset(repo, release, BUNNY_STATIC, archive)
        download_asset(repo, release, BUNNY_MANIFEST, manifest)
        metadata = json.loads(manifest.read_bytes())
        require(set(metadata) == {"version", "commit", "image"} and metadata["version"] == version and metadata["commit"] == sha,
                "Bunny release manifest identity mismatch")
        require(re.fullmatch(re.escape("ghcr.io/" + repo.lower()) + r"@sha256:[a-f0-9]{64}", metadata["image"]),
                "Unexpected Bunny release image")
        unpack(archive, dest, static_only=True)
        static_identity(dest, version, sha)
        shutil.copyfile(manifest, dest / BUNNY_MANIFEST)
    print(f"Verified Bunny release {tag} at {sha} ({digest})")


if __name__ == "__main__":
    if sys.argv[1] == "pack":
        pack(Path.cwd(), Path(sys.argv[2]), sys.argv[3], sys.argv[4])
    elif sys.argv[1] == "download":
        download(sys.argv[2], Path(sys.argv[3]), *sys.argv[4:])
    elif sys.argv[1] == "pack-static":
        pack_static(Path.cwd(), Path(sys.argv[2]), sys.argv[3], sys.argv[4])
    elif sys.argv[1] == "download-bunny":
        download_bunny(sys.argv[2], Path(sys.argv[3]), *sys.argv[4:])
    else:
        raise SystemExit("Expected pack or download")
