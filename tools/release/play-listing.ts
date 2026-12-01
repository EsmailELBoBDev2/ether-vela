import { createHash } from 'node:crypto';
import { parseArgs } from 'node:util';
import { withPlayEdit } from './play';
import app from '../../apps/vela/app.json';

const language = 'en-US';
const directory = new URL('../../docs/store/', import.meta.url);
const imageFiles = {
  icon: ['icon.png'],
  featureGraphic: ['feature-graphic.png'],
  phoneScreenshots: ['phone.jpg'],
  sevenInchScreenshots: ['tablet-7-inch.jpg'],
  tenInchScreenshots: ['tablet.jpg'],
  tvScreenshots: ['tv-home.jpg', 'tv-title.jpg', 'tv-player.jpg'],
  tvBanner: ['tv-banner.png'],
};

export function listingCopy(markdown: string) {
  const section = (heading: string, max: number) => {
    const value = markdown.split(`\n## ${heading}\n`)[1]?.split('\n## ')[0].trim();
    if (!value || Array.from(value).length > max) {
      throw new Error(`${heading} must be between 1 and ${max} characters`);
    }
    return value;
  };
  return {
    language,
    title: app.expo.name,
    shortDescription: section('Short description', 80),
    fullDescription: section('Full description', 4000),
  };
}

async function main() {
  const { values } = parseArgs({ options: {
    'dry-run': { type: 'boolean' },
    verify: { type: 'boolean' },
  } });
  if (values['dry-run'] && values.verify) throw new Error('Choose --dry-run or --verify');

  const copy = listingCopy(await Bun.file(new URL('listing.md', directory)).text());
  const assets = await Promise.all(Object.entries(imageFiles).map(async ([type, filenames]) => {
    const files = await Promise.all(filenames.map(async name => {
      const file = Bun.file(new URL(name, directory));
      const bytes = await file.arrayBuffer();
      if (!bytes.byteLength) throw new Error(`${name} is empty`);
      return { file, sha256: createHash('sha256').update(Buffer.from(bytes)).digest('hex') };
    }));
    return { type, files };
  }));

  const mode = values.verify ? 'read' : values['dry-run'] ? 'validate' : 'commit';
  await withPlayEdit({ mode }, async (edit, play) => {
    type Listing = typeof copy & { video?: string };
    const path = `${edit}/listings`;
    const { listings = [] } = await play<{ listings?: Listing[] }>(path, { method: 'GET' });
    const current = listings.find(listing => listing.language === language);
    const listing = `${path}/${language}`;
    if (Object.entries(copy).some(([key, value]) => current?.[key as keyof Listing] !== value)) {
      if (values.verify) throw new Error('Play listing copy differs from docs/store/listing.md');
      await play(listing, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...current, ...copy }),
      });
    }

    for (const { type, files } of assets) {
      const resource = `${listing}/${type}`;
      const { images = [] } = await play<{ images?: { sha256: string }[] }>(resource, { method: 'GET' });
      if (images.length === files.length && files.every(({ sha256 }, i) => images[i].sha256 === sha256)) continue;
      if (values.verify) throw new Error(`Play image digests differ for ${type}`);
      if (images.length) await play(resource, { method: 'DELETE' });
      for (const { file } of files) {
        await play(`/upload${resource}?uploadType=media`, {
          method: 'POST',
          headers: { 'Content-Type': file.type },
          body: file,
        });
      }
    }
  });
  const action = values.verify ? 'Verified' : values['dry-run'] ? 'Validated without committing' : 'Committed';
  console.log(`${action} en-US listing copy and ${assets.flatMap(asset => asset.files).length} images`);
}

if (import.meta.main) {
  await main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
