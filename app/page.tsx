import type { Metadata } from "next";
import ResearchHub from "../src/research/hub";

export const metadata: Metadata = {
  title: "PrismLab: public data case studies",
  description: "Five interactive case studies about electricity, climate, connectivity, transit and earthquakes, drawn from public sources.",
};

export default function Page() { return <ResearchHub />; }
