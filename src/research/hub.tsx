import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { asset } from "../assets";
import { caseHref, cases } from "./cases";
import { CollectionFooter, PublicationHeader } from "./publication";
import "./research.css";

export default function ResearchHub() {
  const [featured, ...others] = cases;
  return <div className="research-site">
    <a className="research-skip" href="#case-collection">Skip to case studies</a>
    <PublicationHeader />
    <main className="research-width research-hub">
      <section className="research-intro" aria-labelledby="research-title">
        <div className="research-intro-content">
          <h1 id="research-title">Five questions.<br /><em>Public data.</em></h1>
          <p>Explore the evidence behind five stories about electricity, climate, connectivity, transit, and earthquakes.</p>
          <a className="research-button primary" href="#case-collection">Browse the studies</a>
        </div>
        <Link href={caseHref(featured.slug)} className="research-feature" data-theme={featured.theme}
          style={{ "--cover": `url("${asset(featured.image)}")` } as React.CSSProperties}>
          <div className="research-feature-content">
            <span className="research-kicker">{featured.category} · {featured.period}</span>
            <h2>{featured.name}</h2><p>{featured.question}</p>
            <span className="research-feature-stat">{featured.result}</span>
            <span className="research-feature-label">{featured.resultLabel}</span>
          </div>
          <span className="research-feature-arrow" aria-hidden><ArrowUpRight size={22} /></span>
        </Link>
      </section>
      <section id="case-collection" aria-labelledby="case-collection-title">
        <div className="research-section-head">
          <h2 id="case-collection-title">Case studies</h2>
          <Link href={caseHref(featured.slug)}>Open Grid Atlas</Link>
        </div>
        <div className="research-case-grid">
          {others.map(item => <article key={item.slug} data-theme={item.theme} className="research-tile">
            <Link href={caseHref(item.slug)}>
              <div className="research-tile-image" style={{ "--cover": `url("${asset(item.image)}")` } as React.CSSProperties} aria-hidden />
              <div className="research-tile-body">
                <div className="research-tile-meta">{item.category}<span>{item.period}</span></div>
                <h3>{item.name}</h3>
                <p>{item.question}</p>
                <div className="research-tile-evidence"><strong>{item.result}</strong><span>{item.resultLabel}</span></div>
                <div className="research-tile-foot"><span>{item.source}</span><ArrowUpRight size={18} aria-hidden /></div>
              </div>
            </Link>
          </article>)}
        </div>
      </section>
    </main>
    <CollectionFooter />
  </div>;
}
