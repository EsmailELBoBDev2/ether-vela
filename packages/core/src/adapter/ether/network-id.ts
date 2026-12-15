// Ether's Networks shelf shares the collection purpose and role with other shelves.
// Its item GUID reserves this range of smart-collection keys for Home Networks.
export function isEtherNetwork(id: string): boolean {
  if (!/^0000000000000001[0-9a-f]{16}$/.test(id)) return false;
  const key = Number.parseInt(id.slice(16), 16);
  return key >= 6_850_000_000_000_000 && key < 6_900_000_000_000_000;
}
