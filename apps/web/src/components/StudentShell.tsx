"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

const TABS = [
  { href: "/", label: "Home" },
  { href: "/student/requests", label: "Requests" },
  { href: "/digilocker", label: "DigiLocker" },
  { href: "/admin/cycles", label: "Admin" },
];

export function StudentShell({
  children,
  title,
  backHref,
}: {
  children: ReactNode;
  title: string;
  backHref?: string;
}) {
  const pathname = usePathname();

  return (
    <div className="student-shell">
      <header className="student-header">
        {backHref ? (
          <Link href={backHref} className="student-back" aria-label="Back">
            ‹
          </Link>
        ) : (
          <span className="student-back-spacer" />
        )}
        <h1 className="student-title">{title}</h1>
        <span className="student-back-spacer" />
      </header>
      <main className="student-main">{children}</main>
      <nav className="student-bottom-nav" aria-label="Student navigation">
        {TABS.map((tab) => {
          const active =
            tab.href === "/"
              ? pathname === "/"
              : pathname === tab.href || pathname.startsWith(`${tab.href}/`);
          return (
            <Link
              key={tab.href}
              href={tab.href}
              className={active ? "student-tab is-active" : "student-tab"}
            >
              {tab.label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
