import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import "./pramaanit-demo.css";

const inter = Inter({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-inter",
});

export const metadata: Metadata = {
  title: "DigiLocker Document Retrieval POC",
  description:
    "Standalone DigiLocker document retrieval proof of concept with Pramaanit-inspired FLOW-04 / FLOW-07 demo surfaces and Decentro DigiLocker API integration.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={inter.variable}>
      <body className={inter.className}>{children}</body>
    </html>
  );
}
