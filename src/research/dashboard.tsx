"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { ArrowUpRight, BookOpen } from "lucide-react";
import { asset } from "../assets";
import { ReliabilityScope } from "../reliability-ui";
import { inspectCase, unsafeCaseData } from "./data-quality";
import { caseHref, cases, type NewCase } from "./cases";
import { notes } from "./notes";
import { CollectionFooter, PublicationHeader, StudyNav, StudyTrail } from "./publication";
import { GuidedView, ViewActions, useSearchParam } from "./view-state";
import { archiveRoot, parseManifest, resolveRevision, revisionPattern, type WarmingManifest } from "./archive";
import type { CitationState } from "./citation";
import type { TemperatureData } from "./temperature";
import type { ConnectivityData } from "./connectivity";
import type { TransitData } from "./transit";
import type { SeismicData } from "./seismic";
import "./research.css";

const Temperature = dynamic(() => import("./temperature"), { ssr: false });
const Connectivity = dynamic(() => import("./connectivity"), { ssr: false });
const Transit = dynamic(() => import("./transit"), { ssr: false });
const Seismic = dynamic(() => import("./seismic"), { ssr: false });

function CaseCharts({ slug, data, citation }: { slug: NewCase["slug"]; data: unknown; citation?: CitationState }) {
  switch (slug) {
    case "warming": return <Temperature data={data as TemperatureData} citation={citation ?? { pinned: false }} />;
    case "digital-divide": return <Connectivity data={data as ConnectivityData} />;
    case "transit-recovery": return <Transit data={data as TransitData} />;
    case "seismic-atlas": return <Seismic data={data as SeismicData} />;
  }
}

type Loaded = { data: unknown; citation?: CitationState };
class Unavailable extends Error {}

async function json(path: string, signal: AbortSignal) {
  const response = await fetch(asset(path), { signal });
  if (!response.ok) throw new Error("Unable to load " + path);
  return response.json() as Promise<unknown>;
}

async function sha256(bytes: ArrayBuffer) {
  if (!globalThis.crypto?.subtle) return undefined;
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map(byte => byte.toString(16).padStart(2, "0")).join("");
}

/** Warming data: the live route by default, or an archived revision resolved only through the manifest. */
async function loadWarming(snapshot: string | null, signal: AbortSignal): Promise<Loaded> {
  const manifest: Promise<WarmingManifest> = json(archiveRoot + "manifest.json", signal).then(parseManifest);
  if (snapshot === null) {
    manifest.catch(() => undefined);
    const data = await json("research/warming.json", signal) as TemperatureData;
    const record = resolveRevision(await manifest.catch(() => undefined) ?? { schema: 1, case: "warming", revisions: [] }, data.revision);
    return { data, citation: { record, pinned: false } };
  }
  if (!revisionPattern.test(snapshot)) throw new Unavailable("This link does not contain a valid archive revision ID.");
  let index: WarmingManifest;
  try { index = await manifest; } catch (error) {
    if (signal.aborted) throw error;
    throw new Unavailable("The archive index could not be loaded.");
  }
  const record = resolveRevision(index, snapshot);
  if (!record) throw new Unavailable("No archived revision has this ID.");
  const response = await fetch(asset(archiveRoot + record.data.path), { signal }).catch(error => {
    if (signal.aborted) throw error;
    throw new Unavailable("The archived data file could not be loaded.");
  });
  if (!response.ok) throw new Unavailable("The archived data file could not be loaded.");
  const bytes = await response.arrayBuffer();
  const digest = await sha256(bytes);
  if (digest !== undefined && digest !== record.data.sha256) throw new Unavailable("The archived data file failed its integrity check.");
  return { data: JSON.parse(new TextDecoder().decode(bytes)), citation: { record, pinned: true } };
}

export default function CaseDashboard({ item }: { item: NewCase }) {
  const [attempt, tryAgain] = useState(0);
  const requested = useSearchParam("snapshot");
  const snapshot = item.slug === "warming" ? requested : null;
  const request = [item.slug, snapshot ?? "", attempt].join("|");
  // Results are keyed by request so a changed snapshot never shows the previous revision's data.
  const [result, setResult] = useState<{ request: string; loaded?: Loaded; error?: string }>();
  const loaded = result?.request === request ? result.loaded : undefined;
  const error = result?.request === request && result.error !== undefined ? result.error : false;
  useEffect(() => {
    const controller = new AbortController();
    const load = item.slug === "warming" ? loadWarming(snapshot, controller.signal)
      : json(`research/${item.slug}.json`, controller.signal).then(data => ({ data }));
    void load.then(loaded => setResult({ request, loaded })).catch(reason => {
      if (!controller.signal.aborted) setResult({ request, error: reason instanceof Unavailable ? reason.message : "" });
    });
    return () => controller.abort();
  }, [item.slug, snapshot, request]);
  // Reliability checks run on whichever revision loaded, latest or archived.
  const quality = useMemo(() => loaded ? inspectCase(item.slug, loaded.data) : undefined, [loaded, item.slug]);
  const narrative = notes[item.slug];
  const next = cases[(cases.findIndex(candidate => candidate.slug === item.slug) + 1) % cases.length];

  return <div className="research-site" data-theme={item.theme}>
    <a className="research-skip" href="#case-charts">Skip to charts</a>
    <PublicationHeader current={item} />
    <main className="research-width case-main">
      <StudyTrail item={item} />
      <section className="case-hero">
        <div className="case-intro-copy">
          <p className="research-kicker">{item.category} · {item.period}</p>
          <h1>{item.name}</h1>
          <p>{item.question}</p>
          <div className="case-lead">
            <strong>{item.result}</strong><span>{item.resultLabel}</span>
          </div>
          <a className="case-source" href={item.sourceUrl} target="_blank" rel="noreferrer">{item.source} <ArrowUpRight size={14} aria-hidden /></a>
        </div>
        <div className="case-cover" style={{ "--cover": `url("${asset(item.image)}")` } as React.CSSProperties} aria-hidden />
      </section>
      <div className="case-takeaway"><h2>{narrative.findings[0].title}</h2><p>{narrative.lead}</p><GuidedView slug={item.slug} anchor="case-charts" /></div>
      <StudyNav sections={[
        { id: "case-charts", label: "Charts" }, { id: "case-findings", label: "Findings" }, { id: "case-method", label: "Sources" },
      ]} />
      <section id="case-charts" tabIndex={-1} className="case-data" aria-labelledby="case-charts-title">
        <div className="research-section-head"><h2 id="case-charts-title">Explore the data</h2><ViewActions slug={item.slug} anchor="case-charts" /></div>
        {loaded?.citation?.pinned && loaded.citation.record && <p className="case-archive-banner" role="note">
          You are viewing archived revision <code>{loaded.citation.record.id}</code>, retrieved {loaded.citation.record.source.retrieved}.{" "}
          <a href={asset(caseHref(item.slug).slice(1))}>Open the latest data</a>
        </p>}
        <ReliabilityScope input={quality} unavailable={error !== false}>
          {loaded && quality ? (unsafeCaseData(quality) ? <p role="alert" className="case-panel">Resolve the schema or duplicate-key warnings before viewing the charts.</p> :
            <CaseCharts key={item.slug + (snapshot ?? "")} slug={item.slug} data={loaded.data} citation={loaded.citation} />) :
          typeof error === "string" && error ? <div role="alert" className="case-panel case-unavailable">
            <h3>Archived revision unavailable</h3>
            <p>{error} Requested revision: <code>{(snapshot ?? "").slice(0, 64)}</code></p>
            <p><a href={asset(caseHref(item.slug).slice(1))}>Open the latest {item.name} data</a></p>
          </div> :
          error !== false ? <div role="alert" className="case-panel"><p>This dataset could not load.</p>
            <button type="button" onClick={() => tryAgain(value => value + 1)}>Retry data load</button></div> :
            <p role="status" className="case-panel">Loading {item.source} observations…</p>}
        </ReliabilityScope>
      </section>
      <section id="case-findings" className="case-findings" aria-labelledby="case-findings-title">
        <div className="research-section-head"><h2 id="case-findings-title">What the data shows</h2></div>
        <div className="case-findings-list">{narrative.findings.map(note => <article key={note.title}><h3>{note.title}</h3><p>{note.text}</p></article>)}</div>
        <article className="case-conclusion"><BookOpen size={27} aria-hidden /><div><h2>Conclusion</h2><p>{narrative.conclusion}</p></div></article>
      </section>
      <section id="case-method" className="case-panel case-method" aria-label="Sources and methodology">
        <h2>Sources and methodology</h2><p>{narrative.method}</p><p>{narrative.caveat}</p>
        <div className="case-source-links">
          <a href={item.sourceUrl} target="_blank" rel="noreferrer">{item.source} <ArrowUpRight size={15} aria-hidden /></a>
          <a href={narrative.reference} target="_blank" rel="noreferrer">Source methodology <ArrowUpRight size={15} aria-hidden /></a>
        </div>
      </section>
      <Link className="case-next" href={caseHref(next.slug)}>Next case · {next.name}</Link>
    </main>
    <CollectionFooter current={item} />
  </div>;
}
