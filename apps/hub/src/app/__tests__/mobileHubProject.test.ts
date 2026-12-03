import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

/**
 * Contract of the Mesaas Hub iOS shell (`apps/mobile-hub`). The project is text plus PNGs; nothing
 * here builds it. The checks pin the values that must differ from the staff app (`apps/mobile`),
 * so a copied staff value (bundle id, `/dashboard`, the `MesaasNative` bridge name) fails CI.
 */

const ROOT = process.cwd();
const PROJECT = path.join(ROOT, 'apps/mobile-hub');
const APP = path.join(PROJECT, 'ios/App/App');

function read(rel: string): string {
  return readFileSync(path.join(PROJECT, rel), 'utf8');
}

const STAFF_METHODS = [
  'keychainGet',
  'keychainSet',
  'keychainRemove',
  'deviceInfo',
  'openSettings',
  'openUrl',
  'shareFiles',
  'addCalendarEvent',
];

describe('apps/mobile-hub capacitor.config.ts', () => {
  const config = () => read('capacitor.config.ts');

  it('identifies the Hub app and loads /hub/app', () => {
    const src = config();
    expect(src).toContain("appId: 'br.com.mesaas.hub'");
    expect(src).toContain("appName: 'Mesaas Hub'");
    expect(src).toContain("webDir: 'www'");
    expect(src).toContain("process.env.MESAAS_HUB_APP_URL ?? 'https://www.mesaas.com.br'");
    expect(src).toContain('url: `${appUrl}/hub/app`');
    expect(src).toContain("errorPath: 'offline.html'");
    expect(src).toContain("cleartext: appUrl.startsWith('http://')");
    expect(src).toMatch(/allowNavigation: \[new URL\(appUrl\)\.hostname, 'mesaas\.com\.br'\]/);
    expect(src).toContain("contentInset: 'never'");
  });

  it('carries no staff value', () => {
    const src = config();
    expect(src).not.toContain('br.com.mesaas.app');
    expect(src).not.toContain('/dashboard');
    expect(src).not.toMatch(/\bMESAAS_APP_URL\b/);
  });

  it('keeps the staff plugins block', () => {
    const src = config();
    expect(src).toContain('launchAutoHide: true');
    expect(src).toContain("presentationOptions: ['badge', 'sound', 'banner', 'list']");
    expect(src).toContain("resize: 'native'");
  });
});

describe('apps/mobile-hub native plugin', () => {
  const swift = () => readFileSync(path.join(APP, 'MesaasHubNativePlugin.swift'), 'utf8');

  it('exists under the Hub name only', () => {
    expect(existsSync(path.join(APP, 'MesaasHubNativePlugin.swift'))).toBe(true);
    expect(existsSync(path.join(APP, 'MesaasNativePlugin.swift'))).toBe(false);
  });

  it('bridges as MesaasHubNative', () => {
    const src = swift();
    expect(src).toContain('@objc(MesaasHubNativePlugin)');
    expect(src).toContain('public class MesaasHubNativePlugin');
    expect(src).toContain('identifier = "MesaasHubNativePlugin"');
    expect(src).toContain('jsName = "MesaasHubNative"');
  });

  it('exposes exactly the eight staff methods', () => {
    const names = [...swift().matchAll(/CAPPluginMethod\(name: "(\w+)"/g)].map((m) => m[1]);
    expect(names).toEqual(STAFF_METHODS);
  });

  it('registers exactly the methods of the HubNativePlugin interface (app/hubNative.ts)', () => {
    const file = path.join(ROOT, 'apps/hub/src/app/hubNative.ts');
    const sf = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
    const iface = sf.statements.find(
      (st): st is ts.InterfaceDeclaration =>
        ts.isInterfaceDeclaration(st) && st.name.text === 'HubNativePlugin',
    );
    expect(iface).toBeDefined();
    const tsNames = (iface?.members ?? [])
      .filter((m) => ts.isMethodSignature(m) || ts.isPropertySignature(m))
      .map((m) => (m.name && ts.isIdentifier(m.name) ? m.name.text : '?'));
    expect(tsNames.length).toBeGreaterThan(0);
    const swiftNames = [...swift().matchAll(/CAPPluginMethod\(name: "(\w+)"/g)].map((m) => m[1]);
    expect([...swiftNames].sort()).toEqual([...tsNames].sort());
  });

  it('wipes the Keychain after an install, in load()', () => {
    const src = swift();
    expect(src).toMatch(
      /override public func load\(\) \{\s*Self\.wipeKeychainAfterInstallIfNeeded\(\)\s*\}/,
    );
    expect(src).toContain('installedFlag = "mesaas.hub.installed"');
  });

  it('stores under the Hub bundle id, this device only', () => {
    const src = swift();
    expect(src).toContain('keychainService = "br.com.mesaas.hub"');
    expect(src).toContain('kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly');
    expect(src).not.toContain('br.com.mesaas.app');
    expect(src).not.toContain('"mesaas.installed"');
    expect(src).not.toContain('"mesaas-share"');
  });

  it('is registered by MainViewController', () => {
    const src = readFileSync(path.join(APP, 'MainViewController.swift'), 'utf8');
    expect(src).toContain('registerPluginInstance(MesaasHubNativePlugin())');
    expect(src).toContain('allowsLinkPreview = false');
    expect(src).toContain('allowsBackForwardNavigationGestures = true');
  });
});

describe('apps/mobile-hub Info.plist and entitlements', () => {
  it('names the app and declares every usage string', () => {
    const plist = readFileSync(path.join(APP, 'Info.plist'), 'utf8');
    expect(plist).toMatch(/<key>CFBundleDisplayName<\/key>\s*<string>Mesaas Hub<\/string>/);
    expect(plist).toMatch(/<key>ITSAppUsesNonExemptEncryption<\/key>\s*<false\/>/);
    for (const key of [
      'NSPhotoLibraryAddUsageDescription',
      'NSPhotoLibraryUsageDescription',
      'NSCameraUsageDescription',
      'NSMicrophoneUsageDescription',
      'NSCalendarsUsageDescription',
    ]) {
      expect(plist).toMatch(new RegExp(`<key>${key}</key>\\s*<string>O Mesaas Hub [^<]+</string>`));
    }
  });

  it('asks for push', () => {
    const entitlements = readFileSync(path.join(APP, 'App.entitlements'), 'utf8');
    expect(entitlements).toContain('<key>aps-environment</key>');
  });
});

describe('apps/mobile-hub Xcode project', () => {
  const pbxproj = () => read('ios/App/App.xcodeproj/project.pbxproj');

  it('builds the Hub bundle for the Mesaas team', () => {
    const src = pbxproj();
    expect(src.match(/PRODUCT_BUNDLE_IDENTIFIER = br\.com\.mesaas\.hub;/g)).toHaveLength(2);
    expect(src).not.toContain('br.com.mesaas.app');
    expect(src).toContain('DEVELOPMENT_TEAM = 44NSTUX8J9;');
    expect(src).toContain('IPHONEOS_DEPLOYMENT_TARGET = 16.2;');
  });

  it('compiles the Hub plugin file, never the staff one', () => {
    const src = pbxproj();
    expect(src).not.toContain('MesaasNativePlugin.swift');
    expect(src.match(/MesaasHubNativePlugin\.swift/g)?.length).toBeGreaterThanOrEqual(4);
  });
});

describe('apps/mobile-hub assets', () => {
  it('ships an opaque 1024 px icon (no alpha channel)', () => {
    const png = readFileSync(
      path.join(APP, 'Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png'),
    );
    expect(png.subarray(1, 4).toString('latin1')).toBe('PNG');
    expect(png.subarray(12, 16).toString('latin1')).toBe('IHDR');
    expect(png.readUInt32BE(16)).toBe(1024);
    expect(png.readUInt32BE(20)).toBe(1024);
    // Colour type 2 = truecolour RGB. App Store Connect rejects an icon with alpha.
    expect(png[25]).toBe(2);
  });

  it('has an offline page in Portuguese that retries the Hub app', () => {
    const html = read('www/offline.html');
    expect(html).toContain('<html lang="pt-BR">');
    expect(html).toContain("'https://www.mesaas.com.br/hub/app'");
    expect(html).not.toContain('/dashboard');
  });
});
