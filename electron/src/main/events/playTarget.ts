// Ce que « Jouer » ou « Rejoindre » doit lancer : modpack et serveur d'un event, d'un serveur ou d'un pack du catalogue.
import type { RelinkBootstrap as RelinkData, RelinkModpack, RelinkServer } from "../../shared/api";
import { parseServerAddress } from "../auth/offline";

export interface PlayTarget {
  name: string;
  pack: RelinkModpack | null;
  server: RelinkServer | null;
  /** « domaine[:port] », ou null (aucun serveur relié : le jeu s'ouvre sur son menu). */
  address: string | null;
}

export function playTarget(d: Pick<RelinkData, "events" | "servers" | "modpacks">, what: { event?: string; server?: string; pack?: string }): PlayTarget | null {
  const packOf = (id: string | undefined) => (id ? d.modpacks.find((m) => m.id === id) : undefined);
  const out = (name: string, pack: RelinkModpack | undefined, server: RelinkServer | undefined): PlayTarget => {
    const a = parseServerAddress(server?.host);
    return { name, pack: pack ?? null, server: server ?? null, address: a ? (a.port === 25565 ? a.host : `${a.host}:${a.port}`) : null };
  };
  const ofEvent = (id: string): PlayTarget | null => {
    const e = d.events.find((x) => x.id === id);
    if (!e) return null;
    const server = (e.server ? d.servers.find((s) => s.id === e.server) : undefined) ?? d.servers.find((s) => s.event === e.id);
    return out(e.name, packOf(e.pack) ?? d.modpacks.find((m) => m.event === e.id) ?? packOf(server?.pack), server);
  };
  if (what.event) return ofEvent(what.event);
  if (what.server) {
    const s = d.servers.find((x) => x.id === what.server);
    if (!s) return null;
    return out(s.name, (s.event ? ofEvent(s.event)?.pack : null) ?? packOf(s.pack), s);
  }
  if (what.pack) {
    const p = packOf(what.pack);
    const s = d.servers.find((x) => x.pack === what.pack);
    return p || s ? out(p?.name ?? s!.name, p, s) : null;
  }
  return null;
}
