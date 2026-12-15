import type { PersonDetail, TitleDetail } from '@vela/protocol/types';

const producer = { id: 'person-asha-reed', name: 'Asha Reed', role: 'Producer', department: 'Crew' };
const writer = { id: 'person-emil-park', name: 'Emil Park', role: 'Writer', department: 'Writing' };
const director = { id: 'person-lena-ortiz', name: 'Lena Ortiz', role: 'Director', department: 'Directing' };

const credits = new Map([
  ['title-1-1', [producer, writer, director]],
  ['title-1-2', [director]],
]);

export function crewCredits(titleId: string): TitleDetail['crew'] {
  return credits.get(titleId)?.map(({ id, name, role }) => ({ id, name, role }));
}

export function crewProfile(id: string): PersonDetail | undefined {
  const person = [director, writer, producer].find(credit => credit.id === id);
  if (person) return { id, name: person.name, photo: null, roles: [person.department], knownFor: person.department };
}
