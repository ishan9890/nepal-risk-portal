import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Nepal Risk Portal",
  description: "Early demo of a ward-level hazard map for Nepal, based on published hazard models. Not an official risk assessment.",
};

export const viewport: Viewport = { themeColor: "#17333b" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
