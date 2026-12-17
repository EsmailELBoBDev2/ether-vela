import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const xcode = require('xcode');
const withSearchIntent = require('../app.plugin.js');
const { addIntentSource } = withSearchIntent;

// The smallest project Expo's template resembles: the app target, its folder group and Sources phase.
const FIXTURE = `// !$*UTF8*$!
{
	archiveVersion = 1;
	classes = {};
	objectVersion = 54;
	objects = {

/* Begin PBXFileReference section */
		A1 /* Vela.app */ = {isa = PBXFileReference; explicitFileType = wrapper.application; includeInIndex = 0; path = Vela.app; sourceTree = BUILT_PRODUCTS_DIR; };
		F1 /* AppDelegate.swift */ = {isa = PBXFileReference; lastKnownFileType = sourcecode.swift; name = AppDelegate.swift; path = Vela/AppDelegate.swift; sourceTree = "<group>"; };
/* End PBXFileReference section */

/* Begin PBXBuildFile section */
		B1 /* AppDelegate.swift in Sources */ = {isa = PBXBuildFile; fileRef = F1 /* AppDelegate.swift */; };
/* End PBXBuildFile section */

/* Begin PBXGroup section */
		G0 = {isa = PBXGroup; children = (G2 /* Vela */, G1 /* Products */, ); sourceTree = "<group>"; };
		G1 /* Products */ = {isa = PBXGroup; children = (A1 /* Vela.app */, ); name = Products; sourceTree = "<group>"; };
		G2 /* Vela */ = {isa = PBXGroup; children = (F1 /* AppDelegate.swift */, ); name = Vela; sourceTree = "<group>"; };
/* End PBXGroup section */

/* Begin PBXNativeTarget section */
		T1 /* Vela */ = {isa = PBXNativeTarget; buildConfigurationList = L1; buildPhases = (P1 /* Sources */, ); buildRules = (); dependencies = (); name = Vela; productName = Vela; productReference = A1 /* Vela.app */; productType = "com.apple.product-type.application"; };
/* End PBXNativeTarget section */

/* Begin PBXProject section */
		R1 /* Project object */ = {isa = PBXProject; attributes = {}; buildConfigurationList = L0; compatibilityVersion = "Xcode 3.2"; mainGroup = G0; productRefGroup = G1 /* Products */; projectDirPath = ""; projectRoot = ""; targets = (T1 /* Vela */, ); };
/* End PBXProject section */

/* Begin PBXSourcesBuildPhase section */
		P1 /* Sources */ = {isa = PBXSourcesBuildPhase; buildActionMask = 2147483647; files = (B1 /* AppDelegate.swift in Sources */, ); runOnlyForDeploymentPostprocessing = 0; };
/* End PBXSourcesBuildPhase section */

/* Begin XCBuildConfiguration section */
		C0 /* Release */ = {isa = XCBuildConfiguration; buildSettings = {}; name = Release; };
		C1 /* Release */ = {isa = XCBuildConfiguration; buildSettings = {PRODUCT_NAME = Vela; }; name = Release; };
/* End XCBuildConfiguration section */

/* Begin XCConfigurationList section */
		L0 = {isa = XCConfigurationList; buildConfigurations = (C0 /* Release */, ); defaultConfigurationName = Release; };
		L1 = {isa = XCConfigurationList; buildConfigurations = (C1 /* Release */, ); defaultConfigurationName = Release; };
/* End XCConfigurationList section */
	};
	rootObject = R1 /* Project object */;
}
`;

let dir = '';
function project() {
  dir = mkdtempSync(join(tmpdir(), 'search-intent-'));
  const file = join(dir, 'project.pbxproj');
  writeFileSync(file, FIXTURE);
  const value = xcode.project(file);
  value.parseSync();
  return value;
}
afterEach(() => { if (dir) rmSync(dir, { recursive: true, force: true }); dir = ''; });

const live = (section: Record<string, any>) => Object.entries(section ?? {}).filter(([key]) => !key.endsWith('_comment'));

describe('the intent source', () => {
  test('is compiled by the app target itself', () => {
    const p = project();
    expect(addIntentSource(p, 'Vela')).toBe(true);
    const objects = p.hash.project.objects;
    const [ref] = live(objects.PBXFileReference).find(([, file]) => String(file.path).includes('VelaSearchIntent.swift'))!;
    const [build] = live(objects.PBXBuildFile).find(([, file]) => file.fileRef === ref)!;
    expect(objects.PBXSourcesBuildPhase.P1.files.map((file: any) => file.value)).toContain(build);
    expect(objects.PBXGroup.G2.children.map((child: any) => child.value)).toContain(ref);
  });

  test('a second prebuild over the same project adds nothing', () => {
    const p = project();
    addIntentSource(p, 'Vela');
    const before = p.writeSync();
    expect(addIntentSource(p, 'Vela')).toBe(false);
    expect(p.writeSync()).toBe(before);
  });
});

describe('the config plugin', () => {
  const config = () => ({ name: 'Vela', slug: 'vela', ios: { bundleIdentifier: 'app.ether.vela' } });
  const saved = process.env.EXPO_TV;
  afterEach(() => { if (saved === undefined) delete process.env.EXPO_TV; else process.env.EXPO_TV = saved; });

  test('changes nothing for iPhone, iPad or Android', () => {
    delete process.env.EXPO_TV;
    expect(withSearchIntent(config())).toEqual(config());
  });

  test('on Apple TV registers the project change, which adds the intent to the app target once', async () => {
    process.env.EXPO_TV = '1';
    const result: any = withSearchIntent(config());
    const p = project();
    const run = () => result.mods.ios.xcodeproj({ ...result, modResults: p, modRequest: { platform: 'ios', modName: 'xcodeproj', projectName: 'Vela' } });
    const intentFiles = () => live(p.hash.project.objects.PBXFileReference).filter(([, file]) => String(file.path).includes('VelaSearchIntent.swift'));
    await run();
    expect(intentFiles()).toHaveLength(1);
    const once = p.writeSync();
    await run();
    expect(p.writeSync()).toBe(once);
  });

  test('on Apple TV writes the intent into the app folder', async () => {
    process.env.EXPO_TV = '1';
    const result: any = withSearchIntent(config());
    dir = mkdtempSync(join(tmpdir(), 'search-intent-'));
    await result.mods.ios.dangerous({ ...result, modResults: {}, modRequest: { platform: 'ios', modName: 'dangerous', platformProjectRoot: dir, projectRoot: dir, projectName: 'Vela' } });
    const source = readFileSync(join(dir, 'Vela/VelaSearchIntent.swift'), 'utf8');
    expect(source).toContain('struct VelaInAppSearchIntent: ShowInAppSearchResultsIntent');
    expect(source).toContain('VelaSearchRequests.deliver(criteria.term)');
  });
});
