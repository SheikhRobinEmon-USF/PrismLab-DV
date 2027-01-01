import type { Metadata } from "next";
import "./style.css";
import { WorkspaceProvider } from "../src/workspace";

export const metadata: Metadata = {
  title: "PrismLab",
  description: "Interactive studies of public data, and a browser studio for analysing your own CSV and Parquet files.",
};
export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body><WorkspaceProvider>{children}</WorkspaceProvider></body></html>;
}
