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
import { GuidedView, ViewActions } from "./view-state";
import type { TemperatureData } from "./temperature";
import type { ConnectivityData } from "./connectivity";
import type { TransitData } from "./transit";
import type { SeismicData } from "./seismic";
import "./research.css";

const Temperature = dynamic(() => import("./temperature"), { ssr: false });
const Connectivity = dynamic(() => import("./connectivity"), { ssr: false });
const Transit = dynamic(() => import("./transit"), { ssr: false });
const Seismic = dynamic(() => import("./seismic"), { ssr: false });

function CaseCharts({ slug, data }: { slug: NewCase["slug"]; data: unknown }) {
  switch (slug) {
    case "warming": return <Temperature data={data as TemperatureData} />;
    case "digital-divide": return <Connectivity data={data as ConnectivityData} />;
    case "transit-recovery": return <Transit data={data as TransitData} />;
    case "seismic-atlas": return <Seismic data={data as SeismicData} />;
  }
}

export default function CaseDashboard({ item }: { item: NewCase }) {
  const [data, setData] = useState<unknown>();
  const [error, setError] = useState(false);
  const [attempt, tryAgain] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    void fetch(asset(`research/${item.slug}.json`), { signal: controller.signal }).then(response => {
      if (!response.ok) throw new Error("Unable to load dataset.");
      return response.json() as Promise<unknown>;
    }).then(setData).catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [item.slug, attempt]);
  const quality = useMemo(() => data === undefined ? undefined : inspectCase(item.slug, data), [data, item.slug]);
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
        <ReliabilityScope input={quality} unavailable={error}>
          {quality ? (unsafeCaseData(quality) ? <p role="alert" className="case-panel">Resolve the schema or duplicate-key warnings before viewing the charts.</p> :
            <CaseCharts key={item.slug} slug={item.slug} data={data} />) :
          error ? <div role="alert" className="case-panel"><p>This dataset could not load.</p>
            <button type="button" onClick={() => { setError(false); tryAgain(value => value + 1); }}>Retry data load</button></div> :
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
