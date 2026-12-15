import { expect, test } from 'bun:test';
import { entry } from '../src/discovery/models';
import { isEtherNetwork } from '../src/adapter/ether/network-id';
import type { RowEntry } from '../src/wire';

const guid = (key: number) => '0000000000000001' + key.toString(16).padStart(16, '0');

test('recognizes Ether network collection keys at the namespace boundaries', () => {
  expect(isEtherNetwork(guid(6_849_999_999_999_999))).toBe(false);
  expect(isEtherNetwork(guid(6_850_000_000_000_000))).toBe(true);
  expect(isEtherNetwork(guid(6_899_999_999_999_999))).toBe(true);
  expect(isEtherNetwork(guid(6_900_000_000_000_000))).toBe(false);
  expect(isEtherNetwork(guid(6_850_000_000_000_000).replace(/^0{15}1/, '0000000000000002'))).toBe(false);
});

test('network entries preserve their collection link and logo with optional colour and count', () => {
  const id = guid(6_850_000_000_000_000);
  const logo = { id: 'logo', tag: 'fixture', kind: 'logo' as const, color: '#123456',
    sizes: [{ width: 640, height: 240, url: '/network-logo' }] };
  const network = { id: 'occurrence', targetId: id, name: 'Harbor TV', kind: 'collection',
    receiptToken: 'seen', artwork: [logo] } satisfies RowEntry;
  const images = { origin: 'https://ether.example' };
  expect(entry(network, images)).toMatchObject({
    id, kind: 'collection', network: true, name: 'Harbor TV', receipt: 'seen',
    logo: 'https://ether.example/network-logo', accent: '#123456', facts: '',
  });
  expect(entry({ ...network, itemCount: 12, artwork: [{ ...logo, color: 'var(--color)' }] }, images))
    .toMatchObject({ accent: '', facts: '12 titles' });
  expect(entry({ ...network, artwork: [] }, images)).toMatchObject({ network: true, logo: '', facts: '' });
  expect(entry({ ...network, targetId: 'ordinary-collection' }, images).network).toBeUndefined();
});
