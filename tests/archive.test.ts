import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { calculationVersion, parseManifest, resolveRevision, revisionText, trailingMean, type WarmingManifest } from "../src/research/archive";

const root = join(import.meta.dirname, "..");
const archive = join(root, "public/research/archive/warming");
const sha = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");
const read = (path: string) => readFileSync(path);
const manifest = parseManifest(JSON.parse(read(join(archive, "manifest.json")).toString("utf8")));
const live = JSON.parse(read(join(root, "public/research/warming.json")).toString("utf8"));
const temporary: string[] = [];
after(() => { for (const path of temporary) rmSync(path, { recursive: true, force: true }); });

function python(args: string[], cwd = root) {
  return execFileSync("python3", ["scripts/warming_archive.py", ...args], { cwd, encoding: "utf8", stdio: "pipe" });
}
function pythonFails(args: string[], pattern: RegExp) {
  assert.throws(() => python(args), (error: { stderr?: string }) => pattern.test(error.stderr ?? ""));
}
/** A disposable copy of the repository's archive and live route, so the workflow never touches tracked files. */
function sandbox() {
  const dir = mkdtempSync(join(tmpdir(), "prismlab-archive-"));
  temporary.push(dir);
  mkdirSync(join(dir, "public/research"), { recursive: true });
  cpSync(archive, join(dir, "public/research/archive/warming"), { recursive: true });
  cpSync(join(root, "public/research/warming.json"), join(dir, "public/research/warming.json"));
  return dir;
}

test("the live warming route names an archived revision", () => {
  assert.ok(manifest.revisions.length >= 1);
  const record = resolveRevision(manifest, live.revision);
  assert.ok(record, "warming.json must name a manifest revision");
  const { revision, ...payload } = live;
  assert.equal(revision, record.id);
  assert.deepEqual(payload, JSON.parse(read(join(archive, record.data.path)).toString("utf8")));
});

test("each revision ID is derived from its data, source, date, baseline, inputs and method", () => {
  for (const record of manifest.revisions) {
    assert.equal("gistemp-v4-" + sha(revisionText(record)).slice(0, 16), record.id);
    assert.equal(sha(read(join(archive, record.data.path))), record.data.sha256);
    assert.equal(read(join(archive, record.data.path)).length, record.data.bytes);
    assert.equal(sha(read(join(archive, record.evidence.path))), record.evidence.sha256);
  }
});

test("archive directory holds only manifest entries", () => {
  const expected = new Set(["manifest.json", ...manifest.revisions.flatMap(record => [record.data.path, record.evidence.path])]);
  assert.deepEqual(new Set(readdirSync(archive)), expected);
});

test("the published finding, browser calculation and evidence CSV agree", () => {
  const record = manifest.revisions.find(entry => entry.finding.endYear === 2025)!;
  assert.equal(record.calculation.version, calculationVersion);
  assert.equal(record.baseline, "1951–1980");
  assert.equal(record.source.retrieved, "2026-11-26");
  const rows = JSON.parse(read(join(archive, record.data.path)).toString("utf8")).rows;
  const current = trailingMean(rows, 2025)!;
  assert.deepEqual(current.window, [2016, 2025]);
  assert.equal(current.value, record.finding.value);
  assert.equal(current.display, "+1.01°C");
  assert.equal(record.finding.display, current.display);
  const csv = read(join(archive, record.evidence.path)).toString("utf8").split("\r\n");
  assert.equal(csv[0], "Year,Annual anomaly vs. 1951–1980 (°C),Trailing 10-year mean vs. 1951–1980 (°C)");
  assert.equal(csv.at(-2), "2025,1.19,1.014");
  assert.equal(csv.length, 2025 - 1880 + 3);
});

test("snapshot IDs resolve only through the manifest", () => {
  const id = manifest.revisions[0].id;
  assert.equal(resolveRevision(manifest, id)?.id, id);
  for (const bogus of [null, "", "latest", "../warming", id + "0", id.toUpperCase(), "gistemp-v4-0000000000000000",
    "gistemp-v4-../../../x", "gistemp-v4-14c7c1469e225f4a/../"]) {
    assert.equal(resolveRevision(manifest, bogus), undefined, String(bogus));
  }
});

test("manifests with duplicate or misnamed revision IDs are rejected", () => {
  const record = manifest.revisions[0];
  const duplicate: WarmingManifest = { ...manifest, revisions: [record, record] };
  assert.throws(() => parseManifest(duplicate), /Duplicate revision ID/);
  const misnamed = { ...manifest, revisions: [{ ...record, data: { ...record.data, path: "../warming.json" } }] };
  assert.throws(() => parseManifest(misnamed), /outside its archive files/);
  assert.throws(() => parseManifest({ ...manifest, revisions: [{ ...record, id: "../../etc" }] }));
});

test("preparation check accepts the committed archive", () => {
  assert.match(python(["check"]), /\d+ warming revision\(s\) verified/);
});

test("a revised source writes a new revision and leaves published files intact", () => {
  const dir = sandbox();
  const before = Object.fromEntries(readdirSync(join(dir, "public/research/archive/warming"))
    .filter(name => name !== "manifest.json").map(name => [name, sha(read(join(dir, "public/research/archive/warming", name)))]));
  // Re-running the same publication is idempotent.
  python(["archive", "--retrieved", "2026-11-26", "--root", dir]);
  assert.deepEqual(read(join(dir, "public/research/archive/warming/manifest.json")), read(join(archive, "manifest.json")));
  // A test-only revised release becomes the live route and a second, distinct revision.
  writeFileSync(join(dir, "public/research/warming.json"), read(join(root, "fixtures/warming-revised.json")));
  const output = python(["archive", "--retrieved", "2027-01-15", "--root", dir]).trim();
  const [id, display] = output.split(" ");
  const revised = parseManifest(JSON.parse(read(join(dir, "public/research/archive/warming/manifest.json")).toString("utf8")));
  assert.equal(revised.revisions.length, manifest.revisions.length + 1);
  assert.equal(revised.revisions.at(-1)!.id, id);
  assert.notEqual(id, manifest.revisions[0].id);
  assert.equal(display, "+1.03°C");
  assert.deepEqual(revised.revisions.slice(0, -1), manifest.revisions);
  for (const [name, digest] of Object.entries(before)) {
    assert.equal(sha(read(join(dir, "public/research/archive/warming", name))), digest, name + " changed");
  }
  assert.equal(JSON.parse(read(join(dir, "public/research/warming.json")).toString("utf8")).revision, id);
  python(["check", "--root", dir]);
});

test("the preparation check rejects altered files and duplicate or forged IDs", () => {
  const record = manifest.revisions[0];
  const altered = sandbox();
  const path = join(altered, "public/research/archive/warming", record.evidence.path);
  writeFileSync(path, read(path).toString("utf8").replace("2025,1.19,1.014", "2025,1.19,1.020"));
  pythonFails(["check", "--root", altered], /altered after publication/);
  pythonFails(["archive", "--retrieved", "2026-11-26", "--root", altered], /altered after publication/);

  const duplicated = sandbox();
  const manifestPath = join(duplicated, "public/research/archive/warming/manifest.json");
  const copy = JSON.parse(read(manifestPath).toString("utf8"));
  writeFileSync(manifestPath, JSON.stringify({ ...copy, revisions: [...copy.revisions, copy.revisions[0]] }));
  pythonFails(["check", "--root", duplicated], /Duplicate revision ID/);

  const forged = sandbox();
  const forgedPath = join(forged, "public/research/archive/warming/manifest.json");
  const entries = JSON.parse(read(forgedPath).toString("utf8"));
  entries.revisions[0].source.retrieved = "2026-11-27";
  writeFileSync(forgedPath, JSON.stringify(entries));
  pythonFails(["check", "--root", forged], /does not match its recorded metadata/);
});
