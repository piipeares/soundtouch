"use client";

import type { ReactNode } from "react";
import {
  Plus,
  LogOut,
  DollarSign,
  Package,
  Users,
  MessageSquare,
  CalendarCheck,
} from "lucide-react";
import Logo from "@/components/layout/Logo";
import { useCurrency } from "@/context/CurrencyContext";
import { clsx } from "clsx";

export type AdminTab = "instruments" | "clients" | "leads" | "reservations";

const TABS: {
  id: AdminTab;
  label: string;
  icon: typeof Package;
  title: string;
  subtitle: string;
}[] = [
  {
    id: "instruments",
    label: "Instrumentos",
    icon: Package,
    title: "Gestión de Instrumentos",
    subtitle: "Altas, ediciones y bajas del catálogo público.",
  },
  {
    id: "clients",
    label: "Clientes",
    icon: Users,
    title: "Clientes registrados",
    subtitle: "Cuentas creadas en el sitio.",
  },
  {
    id: "leads",
    label: "Consultas",
    icon: MessageSquare,
    title: "Consultas recibidas",
    subtitle: "Leads registrados antes de derivar a WhatsApp.",
  },
  {
    id: "reservations",
    label: "Reservas",
    icon: CalendarCheck,
    title: "Reservas y señas",
    subtitle: "Estado de las Reserva Flex iniciadas con Mercado Pago.",
  },
];

interface DashboardProps {
  activeTab: AdminTab;
  onTabChange: (tab: AdminTab) => void;
  onNew: () => void;
  onLogout: () => void;
  instrumentCount: number;
  error: string;
  children: ReactNode;
}

/**
 * Shell del panel admin: header glass (logo + moneda + acciones), barra de
 * tabs y el panel activo como children. El CRUD y la sesión viven en
 * admin/page.tsx; cada panel resuelve su propia data.
 */
export default function Dashboard({
  activeTab,
  onTabChange,
  onNew,
  onLogout,
  instrumentCount,
  error,
  children,
}: DashboardProps) {
  const { currency, toggleCurrency } = useCurrency();
  const current = TABS.find((tab) => tab.id === activeTab) ?? TABS[0];

  return (
    <div className="min-h-screen bg-background">
      <header className="sticky top-0 z-50 border-b border-white/10 bg-white/5 backdrop-blur-xl">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="flex h-16 items-center justify-between gap-4">
            <Logo />
            <div className="flex items-center gap-3">
              <button
                onClick={toggleCurrency}
                className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-sm font-medium text-zinc-300 transition-colors hover:border-brand-accent/50 hover:text-brand-accent"
                aria-label={`Cambiar moneda (actual: ${currency})`}
              >
                <DollarSign size={16} aria-hidden="true" />
                <span>{currency}</span>
              </button>
              {activeTab === "instruments" && (
                <button
                  onClick={onNew}
                  className="inline-flex items-center gap-2 rounded-full bg-brand-accent px-4 py-2 text-sm font-semibold text-brand-black transition-colors hover:bg-brand-accent-bright"
                >
                  <Plus size={18} aria-hidden="true" />
                  Nuevo Instrumento
                </button>
              )}
              <button
                onClick={onLogout}
                className="inline-flex items-center gap-2 text-sm text-zinc-400 transition-colors hover:text-foreground"
              >
                <LogOut size={16} aria-hidden="true" />
                Cerrar Sesión
              </button>
            </div>
          </div>

          <nav
            aria-label="Secciones del panel"
            className="flex gap-1 overflow-x-auto pb-2"
          >
            {TABS.map((tab) => {
              const Icon = tab.icon;
              const active = tab.id === activeTab;
              return (
                <button
                  key={tab.id}
                  onClick={() => onTabChange(tab.id)}
                  aria-current={active ? "page" : undefined}
                  className={clsx(
                    "inline-flex shrink-0 items-center gap-2 rounded-full px-4 py-2 text-sm font-medium transition-colors",
                    active
                      ? "bg-brand-accent text-brand-black"
                      : "text-zinc-400 hover:bg-white/5 hover:text-foreground"
                  )}
                >
                  <Icon size={16} aria-hidden="true" />
                  {tab.label}
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
        <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-sm font-semibold uppercase tracking-widest text-brand-accent">
              Panel
            </p>
            <h1 className="mt-1 font-display text-2xl font-bold text-foreground md:text-3xl">
              {current.title}
            </h1>
            <p className="mt-1 text-sm text-zinc-400">{current.subtitle}</p>
          </div>
          {activeTab === "instruments" && (
            <span className="rounded-full border border-white/10 bg-white/5 px-3 py-1 text-sm text-zinc-400">
              {instrumentCount} en catálogo
            </span>
          )}
        </div>

        {error && (
          <div
            role="alert"
            className="mb-6 rounded-xl border border-red-500/50 bg-red-500/10 p-4 text-sm text-red-400"
          >
            {error}
          </div>
        )}

        {children}
      </main>
    </div>
  );
}
