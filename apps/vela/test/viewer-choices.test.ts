import { expect, test } from 'bun:test';
import { viewerChoices, type ViewerServer } from '../src/viewer-choices';

const owner = { id: 'owner', providerId: 'member-1', name: 'Alex', avatar: 'https://example.com/alex.jpg' };
const child = { id: 'child', providerId: 'member-2', name: 'Riley', protected: true };
const server: ViewerServer = {
  id: 'home', name: 'Home', active: { accountId: 'family', profileId: 'child' },
  accounts: [{ id: 'family', name: 'Family', profiles: [owner, child] }],
};
const other: ViewerServer = {
  id: 'travel', name: 'Travel', active: { accountId: 'family', profileId: 'owner' },
  accounts: [{ id: 'family', name: 'Guest', profiles: [{ ...owner, name: ' alex ' }] }],
};

test('flattens saved accounts and keeps exact activation scopes, even with reused IDs', () => {
  const choices = viewerChoices([server, other], 'home', undefined, 'https://example.com/current.jpg');
  expect(choices.map(({ name, current, protected: locked, caption }) => ({ name, current, locked, caption }))).toEqual([
    { name: 'Alex', current: false, locked: false, caption: 'Home' },
    { name: 'Riley', current: true, locked: true, caption: undefined },
    { name: ' alex ', current: false, locked: false, caption: 'Travel' },
  ]);
  expect(choices[0]?.avatarUrl).toBe(owner.avatar);
  expect(choices[1]?.avatarUrl).toBe('https://example.com/current.jpg');
  expect(choices[1]).toMatchObject({ serverId: 'home', selection: server.active });
  expect(choices[0]?.id).not.toBe(choices[2]?.id);
});

test('offers unsaved group members and keeps the saved choice when a group member already has an account', () => {
  const member = { id: 'member-3', name: 'Jordan', initials: 'J', pinRequired: true };
  const groups = {
    active: { id: 'member-2', name: 'Riley', initials: 'R', pinRequired: false },
    switchable: [{ id: 'member-1', name: 'Alex', initials: 'A', pinRequired: false }, member],
  };
  const choices = viewerChoices([server], 'home', groups);
  expect(choices.map(choice => choice.name)).toEqual(['Alex', 'Riley', 'Jordan']);
  expect(choices[0]).toMatchObject({ selection: { accountId: 'family', profileId: 'owner' } });
  expect(choices[2]).toMatchObject({ profile: member, protected: true, current: false });
  expect(viewerChoices([server, other], 'travel', undefined).some(choice => choice.name === 'Jordan')).toBe(false);
});

test('names the account when duplicate profile names share a server', () => {
  const local = { ...server, accounts: [...server.accounts, { id: 'guest', name: 'Guest', profiles: [owner] }] };
  expect(viewerChoices([local], 'home').map(choice => choice.caption)).toEqual(['Home · Family', undefined, 'Home · Guest']);
  expect(viewerChoices([{ ...server, accounts: [] }], 'home')).toEqual([]);
});
