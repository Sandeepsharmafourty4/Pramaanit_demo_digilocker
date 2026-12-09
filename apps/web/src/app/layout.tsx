import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "DigiLocker Document Retrieval POC",
  description:
    "Standalone DigiLocker document retrieval proof of concept with mock and gated DigiLocker API modes.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
