"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

const NAV = [
  { href: "/admin/cycles", label: "Admissions", icon: "◎" },
  { href: "/student/requests", label: "Student demo", icon: "◇" },
  { href: "/digilocker", label: "DigiLocker API", icon: "▣" },
];

export function AdminShell({
  children,
  title = "Pramaanit University Panel | Admissions Control",
}: {
  children: ReactNode;
  title?: string;
}) {
  const pathname = usePathname();

  return (
    <div className="admin-shell">
      <aside className="admin-sidebar" aria-label="Admin navigation">
        <div className="admin-logo">
          <span className="admin-logo-mark">pramaanit</span>
          <span className="admin-logo-sub">Demo POC</span>
        </div>
        <nav className="admin-nav">
          {NAV.map((item) => {
            const active =
              pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={active ? "admin-nav-item is-active" : "admin-nav-item"}
              >
                <span aria-hidden>{item.icon}</span>
                {item.label}
              </Link>
            );
          })}
        </nav>
        <p className="admin-sidebar-note">
          FLOW-04 inspired admin chrome. DigiLocker preference is demo UI;
          Decentro live calls remain on DigiLocker API screens.
        </p>
      </aside>
      <div className="admin-main">
        <header className="admin-topbar">
          <p className="admin-topbar-title">{title}</p>
          <div className="admin-topbar-actions">
            <span className="admin-chip">Demo</span>
            <span className="admin-avatar" aria-hidden />
          </div>
        </header>
        <div className="admin-content">{children}</div>
      </div>
    </div>
  );
}
