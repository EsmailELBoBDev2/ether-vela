import type { SavedProfile, SwitchableProfile, Vela, ViewerSelection } from '@vela/core';

export type ViewerServer = ReturnType<Vela['auth']['savedViewers']>[number];
export type SavedViewerChoice = { serverId: string; selection: ViewerSelection; profile: SavedProfile };
export type ViewerChoice = (SavedViewerChoice | { profile: SwitchableProfile }) & {
  id: string;
  name: string;
  avatarUrl?: string;
  protected: boolean;
  current: boolean;
  caption?: string;
};

export function viewerChoices(servers: readonly ViewerServer[], activeServer: string, groups?: Awaited<ReturnType<Vela['auth']['groupProfiles']>>, avatar?: string): ViewerChoice[] {
  type Entry = { choice: ViewerChoice; server: string; account: string; providerId: string };
  const entries = servers.flatMap(server => {
    const saved: Entry[] = server.accounts.flatMap(account => account.profiles.map(profile => {
      const current = server.id === activeServer && server.active?.accountId === account.id && server.active.profileId === profile.id;
      const choice: ViewerChoice = {
        id: JSON.stringify([server.id, account.id, profile.id]),
        serverId: server.id,
        selection: { accountId: account.id, profileId: profile.id },
        profile,
        name: profile.name,
        avatarUrl: profile.avatar ?? (current ? avatar : undefined) ?? (account.profiles.length === 1 ? account.avatar : undefined),
        protected: !!profile.protected,
        current,
      };
      return { choice, server: server.name, account: account.name, providerId: profile.providerId };
    }));
    if (server.id === activeServer && groups) {
      const account = server.accounts.find(item => item.id === server.active?.accountId);
      const savedIds = new Set(saved.map(entry => entry.providerId));
      for (const profile of groups.switchable) {
        if (savedIds.has(profile.id)) continue;
        savedIds.add(profile.id);
        saved.push({
          choice: { id: JSON.stringify([server.id, profile.id]), profile, name: profile.name, protected: profile.pinRequired, current: false },
          server: server.name,
          account: account?.name ?? groups.active.name,
          providerId: profile.id,
        });
      }
    }
    return saved;
  });
  const byName = new Map<string, typeof entries>();
  for (const entry of entries) {
    const name = entry.choice.name.trim().toLowerCase();
    const matches = byName.get(name);
    if (matches) matches.push(entry);
    else byName.set(name, [entry]);
  }
  for (const matches of byName.values()) {
    if (matches.length < 2) continue;
    for (const entry of matches) {
      const sharedServer = matches.some(other => other !== entry && other.server === entry.server);
      entry.choice.caption = sharedServer && entry.account !== entry.server ? `${entry.server} · ${entry.account}` : entry.server;
    }
  }
  return entries.map(entry => entry.choice);
}
