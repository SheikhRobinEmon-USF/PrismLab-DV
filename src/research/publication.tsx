import Link from "next/link";
import { Activity, ArrowUpRight, ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import { cases, caseHref, type ResearchCase } from "./cases";
import "./editorial.css";

export function PublicationHeader({ current, children }: { current?: ResearchCase; children?: ReactNode }) {
  return <header className="pub-header">
    <div className="pub-width pub-header-inner">
      <Link href="/" className="pub-brand"><span><Activity size={21} aria-hidden /></span>PrismLab</Link>
      <nav aria-label={current ? "Case navigation" : "Site navigation"}>
        <Link href={current ? "/#case-collection" : "#case-collection"}>{current ? "All cases" : "Case studies"}</Link>
        {children}
        <Link href="/studio/">Dataset studio</Link>
      </nav>
    </div>
  </header>;
}

export function StudyTrail({ item }: { item: ResearchCase }) {
  return <p className="pub-trail"><Link href="/#case-collection">Research</Link><ChevronRight size={14} aria-hidden /><span>{item.category}</span></p>;
}

export function StudyNav({ sections }: { sections: { id: string; label: string }[] }) {
  return <nav className="pub-study-nav" aria-label="In this case">
    {sections.map(({ id, label }) => <a href={"#" + id} key={id}>{label}</a>)}
  </nav>;
}

export function CollectionFooter({ current }: { current?: ResearchCase }) {
  return <footer className="pub-width pub-footer">
    <div className="pub-footer-head"><Link href="/" className="pub-brand"><span><Activity size={18} aria-hidden /></span>PrismLab</Link>
      <Link href="/studio/">Dataset studio <ArrowUpRight size={15} aria-hidden /></Link></div>
    {current && <nav aria-label="All case studies">
      {cases.map(item => <Link key={item.slug} href={caseHref(item.slug)} aria-current={item.slug === current.slug ? "page" : undefined}>{item.name}</Link>)}
    </nav>}
  </footer>;
}
