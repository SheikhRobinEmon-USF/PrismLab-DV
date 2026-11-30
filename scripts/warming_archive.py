"""Archive immutable revisions of the warming case so published citations keep resolving.

Each revision stores the normalized GISTEMP payload byte for byte, the evidence CSV behind
the cited finding, and a manifest record. The revision ID is derived from the data digest,
source URL, retrieval date, baseline, input SHA-256 digests and calculation version, so a
change to any of them produces a new ID. Published archive files are never rewritten.

Usage:
  python scripts/warming_archive.py archive --retrieved YYYY-MM-DD [--root DIR]
  python scripts/warming_archive.py check [--root DIR]
"""
import argparse
import csv
import hashlib
import io
import json
import re
import sys
from datetime import date
from pathlib import Path

SOURCE_NAME = "NASA GISS GISTEMP v4"
SOURCE_URL = "https://data.giss.nasa.gov/gistemp/tabledata_v4/GLB.Ts+dSST.csv"
SOURCE_PAGE = "https://data.giss.nasa.gov/gistemp/"
BASELINE = "1951–1980"
CALCULATION = {
    "version": "trailing-mean/1",
    "description": "Arithmetic mean of NASA’s January–December annual anomaly for the end year and the nine preceding complete years.",
}
END_YEAR = 2025
ID_PATTERN = re.compile(r"^gistemp-v4-[0-9a-f]{16}$")
ARCHIVE = Path("public") / "research" / "archive" / "warming"
LIVE = Path("public") / "research" / "warming.json"


class ArchiveError(Exception):
    pass


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def serialize(data: dict) -> bytes:
    return (json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n").encode("utf-8")


def revision_id(data_sha256: str, source_url: str, retrieved: str, baseline: str, inputs: dict, calculation: str) -> str:
    lines = ["prismlab-warming-revision/1", "data-sha256:" + data_sha256, "source-url:" + source_url,
             "retrieved:" + retrieved, "baseline:" + baseline,
             *["input-sha256:" + name + "=" + inputs[name] for name in sorted(inputs)], "calculation:" + calculation]
    return "gistemp-v4-" + sha256("\n".join(lines).encode("utf-8"))[:16]


def signed(value: float, digits: int) -> str:
    text = f"{abs(value):.{digits}f}".rstrip("0").rstrip(".")
    if text == "0":
        return "0"
    return ("+" if value > 0 else "−") + text


def trailing_mean(rows: list, end_year: int) -> tuple[list[int], float]:
    years = [row[0] for row in rows]
    if end_year not in years:
        raise ArchiveError(f"The snapshot has no annual value for {end_year}.")
    index = years.index(end_year)
    if index < 9:
        raise ArchiveError(f"{end_year} has fewer than ten years of history.")
    window = rows[index - 9:index + 1]
    total = 0.0
    for row in window:
        total += row[1]
    return [window[0][0], window[-1][0]], total / len(window)


def finding(rows: list, end_year: int) -> dict:
    window, value = trailing_mean(rows, end_year)
    display = signed(value, 2) + "°C"
    return {
        "measure": "Trailing 10-year mean", "endYear": end_year, "window": window, "value": value, "display": display,
        "text": f"The trailing ten-year mean for {window[0]}–{window[1]} was {display} relative to the {BASELINE} baseline.",
    }


def evidence_csv(rows: list, end_year: int) -> bytes:
    output = io.StringIO()
    writer = csv.writer(output, lineterminator="\r\n")
    writer.writerow(["Year", f"Annual anomaly vs. {BASELINE} (°C)", f"Trailing 10-year mean vs. {BASELINE} (°C)"])
    included = [row for row in rows if row[0] <= end_year]
    for index, row in enumerate(included):
        mean = None if index < 9 else trailing_mean(included, row[0])[1]
        writer.writerow([row[0], f"{row[1]:.2f}", "" if mean is None else f"{mean:.3f}"])
    return output.getvalue().encode("utf-8")


def parse_payload(payload: bytes) -> dict:
    data = json.loads(payload)
    if set(data) != {"rows", "provenance"}:
        raise ArchiveError("An archived payload must contain only rows and provenance.")
    if serialize(data) != payload:
        raise ArchiveError("The payload is not in the normalized serialization.")
    years = [row[0] for row in data["rows"]]
    if years != list(range(years[0], years[-1] + 1)):
        raise ArchiveError("Annual rows must be consecutive years.")
    return data


def record_for(payload: bytes, retrieved: str, end_year: int = END_YEAR) -> tuple[dict, bytes]:
    date.fromisoformat(retrieved)
    data = parse_payload(payload)
    inputs = data["provenance"]
    digest = sha256(payload)
    id = revision_id(digest, SOURCE_URL, retrieved, BASELINE, inputs, CALCULATION["version"])
    evidence = evidence_csv(data["rows"], end_year)
    return {
        "id": id,
        "data": {"path": id + ".json", "sha256": digest, "bytes": len(payload)},
        "evidence": {"path": id + ".csv", "sha256": sha256(evidence)},
        "source": {"name": SOURCE_NAME, "url": SOURCE_URL, "page": SOURCE_PAGE, "retrieved": retrieved, "inputs": inputs},
        "baseline": BASELINE,
        "coverage": [data["rows"][0][0], data["rows"][-1][0]],
        "calculation": CALCULATION,
        "finding": finding(data["rows"], end_year),
    }, evidence


def load_manifest(directory: Path) -> dict:
    path = directory / "manifest.json"
    if not path.exists():
        return {"schema": 1, "case": "warming", "revisions": []}
    return json.loads(path.read_text(encoding="utf-8"))


def check(directory: Path, manifest: dict | None = None) -> dict:
    """Verify every published revision. Raise ArchiveError on duplicate, altered or missing entries."""
    manifest = manifest or load_manifest(directory)
    if manifest.get("schema") != 1 or manifest.get("case") != "warming":
        raise ArchiveError("Unknown archive manifest.")
    seen = set()
    for record in manifest["revisions"]:
        id = record["id"]
        if not ID_PATTERN.match(id):
            raise ArchiveError(f"Malformed revision ID {id!r}.")
        if id in seen:
            raise ArchiveError(f"Duplicate revision ID {id}.")
        seen.add(id)
        if record["data"]["path"] != id + ".json" or record["evidence"]["path"] != id + ".csv":
            raise ArchiveError(f"Revision {id} points outside its archive files.")
        source = record["source"]
        expected = revision_id(record["data"]["sha256"], source["url"], source["retrieved"], record["baseline"],
                               source["inputs"], record["calculation"]["version"])
        if expected != id:
            raise ArchiveError(f"Revision {id} does not match its recorded metadata (expected {expected}).")
        for kind in ("data", "evidence"):
            path = directory / record[kind]["path"]
            if not path.exists():
                raise ArchiveError(f"Revision {id} is missing {path.name}.")
            if sha256(path.read_bytes()) != record[kind]["sha256"]:
                raise ArchiveError(f"Archived file {path.name} was altered after publication.")
        if record["calculation"]["version"] == CALCULATION["version"]:
            rebuilt, evidence = record_for((directory / record["data"]["path"]).read_bytes(), source["retrieved"],
                                           record["finding"]["endYear"])
            if rebuilt["finding"] != record["finding"] or sha256(evidence) != record["evidence"]["sha256"]:
                raise ArchiveError(f"Revision {id} no longer reproduces its published finding.")
    return manifest


def archive(root: Path, payload: bytes, retrieved: str, end_year: int = END_YEAR) -> dict:
    """Publish a payload as a revision. Idempotent for an existing revision; never rewrites published files."""
    directory = root / ARCHIVE
    manifest = check(directory)
    record, evidence = record_for(payload, retrieved, end_year)
    existing = next((entry for entry in manifest["revisions"] if entry["id"] == record["id"]), None)
    if existing:
        if existing != record:
            raise ArchiveError(f"Revision {record['id']} already exists with different metadata.")
        return existing
    directory.mkdir(parents=True, exist_ok=True)
    for name, content in ((record["data"]["path"], payload), (record["evidence"]["path"], evidence)):
        path = directory / name
        if path.exists() and path.read_bytes() != content:
            raise ArchiveError(f"Refusing to overwrite unpublished archive file {name}.")
        path.write_bytes(content)
    manifest["revisions"].append(record)
    check(directory, manifest)
    (directory / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return record


def publish(root: Path, data: dict, retrieved: str) -> dict:
    """Archive the normalized warming data and write the live route with its revision ID."""
    payload = serialize({"rows": data["rows"], "provenance": data["provenance"]})
    record = archive(root, payload, retrieved)
    (root / LIVE).write_bytes(serialize({"rows": data["rows"], "provenance": data["provenance"], "revision": record["id"]}))
    return record


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("command", choices=["archive", "check"])
    parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parents[1])
    parser.add_argument("--retrieved", help="Source retrieval date, YYYY-MM-DD (required for archive)")
    args = parser.parse_args()
    try:
        if args.command == "check":
            manifest = check(args.root / ARCHIVE)
            print(f"{len(manifest['revisions'])} warming revision(s) verified.")
            return
        if not args.retrieved:
            parser.error("archive requires --retrieved")
        live = json.loads((args.root / LIVE).read_text(encoding="utf-8"))
        record = publish(args.root, live, args.retrieved)
        print(record["id"], record["finding"]["display"])
    except ArchiveError as error:
        sys.exit("Archive error: " + str(error))


if __name__ == "__main__":
    main()
