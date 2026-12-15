import assert from 'node:assert/strict';
import { EXAMPLE_CELLS } from '../src/data/exampleLayouts';
import { TECH_PRESETS } from '../src/data/defaultTech';
import {
  buildProjectPreview,
  buildStoredWorkspaceProject,
  computeWorkspaceStorageStats,
  deleteWorkspaceProject,
  duplicateWorkspaceProject,
  exportAllProjectsBundleJson,
  formatRelativeTimestamp,
  formatStorageBytes,
  generateProjectId,
  getActiveWorkspaceProjectId,
  getWorkspaceProject,
  importProjectsBundleJson,
  listWorkspaceProjects,
  MAX_PREVIEW_RECTS,
  parseProjectJsonText,
  renameWorkspaceProject,
  resetMemoryWorkspaceStoreForTests,
  sanitizeFileSlug,
  saveProjectToDiskHandle,
  saveWorkspaceProject,
  setActiveWorkspaceProjectId,
  WORKSPACE_BUNDLE_FORMAT,
  type LocalDiskFileHandle,
} from '../src/engine/projectWorkspaceStore';
import type { LayoutBox, LayoutProject } from '../src/types/vlsi';
import {
  generateRandomVerifier,
  sha256CodeChallenge,
  syncWorkspaceWithCloud,
  type CloudProviderAdapter,
  type CloudRemoteFile,
  type CloudSession,
} from '../src/engine/cloudSyncEngine';

let passed = 0;
function check(name: string, fn: () => void | Promise<void>) {
  return Promise.resolve()
    .then(fn)
    .then(() => {
      passed += 1;
      console.log(`  ✓ ${name}`);
    })
    .catch((err) => {
      console.error(`  ✗ ${name}`);
      throw err;
    });
}

async function run() {
  console.log('\n=== VLSI Studio Project Workspace & Auto-Save Test Suite ===');
  const sky130 = TECH_PRESETS[0];
  const inv = EXAMPLE_CELLS[0];

  await check('1. CRUD lifecycle (save, list newest-first, get, rename, duplicate, delete)', async () => {
    resetMemoryWorkspaceStoreForTests();

    const p1 = buildStoredWorkspaceProject({
      id: 'proj_alpha',
      name: 'Lab1_Inverter',
      version: '1.9.0',
      cellName: inv.name,
      tech: sky130,
      boxes: inv.boxes,
      labels: inv.labels,
      instances: [],
      cellLibrary: {},
      mosfetCount: 2,
      currentExampleId: inv.id,
      refNetlistText: '* Golden SPICE\nM1 OUT IN 0 0 NMOS W=6 L=2\n',
      schematicDraft: {
        cellName: inv.name,
        comps: [{ id: 'c1', kind: 'nmos', name: 'M1', x: 100, y: 100, rot: 0 }],
        wires: [],
        lastSyncedLayoutSignature: 'sig1',
      },
      createdAt: 1000,
      updatedAt: 2000,
    });

    const p2 = buildStoredWorkspaceProject({
      id: 'proj_beta',
      name: 'Lab2_OTA',
      version: '1.9.0',
      cellName: 'OTA_5T',
      tech: sky130,
      boxes: inv.boxes,
      labels: inv.labels,
      instances: [],
      cellLibrary: {},
      mosfetCount: 5,
      currentExampleId: 'ota_5t_diff',
      createdAt: 1500,
      updatedAt: 4000,
    });

    assert.equal(await saveWorkspaceProject(p1), true);
    assert.equal(await saveWorkspaceProject(p2), true);

    const listed = await listWorkspaceProjects();
    assert.equal(listed.length, 2);
    assert.equal(listed[0].id, 'proj_beta', 'newest project sorted first');
    assert.equal(listed[1].id, 'proj_alpha');
    assert.equal(listed[1].hasSchematic, true);
    assert.equal(listed[0].hasSchematic, false);

    await setActiveWorkspaceProjectId('proj_alpha');
    assert.equal(await getActiveWorkspaceProjectId(), 'proj_alpha');

    const fetched = await getWorkspaceProject('proj_alpha');
    assert.ok(fetched);
    assert.equal(fetched.payload.refNetlistText?.includes('Golden SPICE'), true);
    assert.ok(fetched.payload.schematicDraft);

    const renamed = await renameWorkspaceProject('proj_alpha', 'Lab1_Inverter_Final');
    assert.ok(renamed);
    assert.equal(renamed.name, 'Lab1_Inverter_Final');
    assert.equal(renamed.payload.projectName, 'Lab1_Inverter_Final');

    const dup = await duplicateWorkspaceProject('proj_alpha', 'Copy');
    assert.ok(dup);
    assert.notEqual(dup.id, 'proj_alpha');
    assert.equal(dup.name, 'Lab1_Inverter_Final (Copy)');
    assert.equal((await listWorkspaceProjects()).length, 3);

    assert.equal(await deleteWorkspaceProject(dup.id), true);
    assert.equal((await listWorkspaceProjects()).length, 2);
  });

  await check('2. Vector silicon preview caps huge layouts at MAX_PREVIEW_RECTS with tight bounds', () => {
    const hugeBoxes: LayoutBox[] = [];
    for (let i = 0; i < 6000; i++) {
      hugeBoxes.push({
        id: `b_${i}`,
        layer: i % 3 === 0 ? 'metal1' : i % 3 === 1 ? 'poly' : 'ndiff',
        x1: i * 2,
        y1: (i % 40) * 3,
        x2: i * 2 + 4,
        y2: (i % 40) * 3 + 4,
      });
    }
    const preview = buildProjectPreview(hugeBoxes, [], {}, sky130);
    assert.ok(preview.rects.length <= MAX_PREVIEW_RECTS);
    assert.ok(preview.rects.length > 100);
    assert.ok(preview.bounds);
    assert.equal(preview.bounds.minX, 0);
    assert.equal(preview.bounds.maxX, 5999 * 2 + 4);
  });

  await check('3. Legacy v1.5 .vlsi.json backward compatibility & invalid JSON handling', () => {
    const legacy: LayoutProject = {
      version: '1.5.0',
      cellName: 'LEGACY_INV',
      techId: 'sky130',
      boxes: inv.boxes,
      labels: inv.labels,
    };
    const parsed = parseProjectJsonText(JSON.stringify(legacy));
    assert.ok(parsed);
    assert.equal(parsed.kind, 'single');
    assert.equal(parsed.project.cellName, 'LEGACY_INV');
    assert.equal(parsed.project.boxes.length, inv.boxes.length);

    assert.equal(parseProjectJsonText('{not valid json'), null);
    assert.equal(parseProjectJsonText(JSON.stringify({ hello: 'world' })), null);
  });

  await check('4. Multi-project workspace bundle export & import round-trip', async () => {
    const bundleText = await exportAllProjectsBundleJson('1.9.0');
    const parsed = parseProjectJsonText(bundleText);
    assert.ok(parsed);
    assert.equal(parsed.kind, 'bundle');
    assert.equal(parsed.bundle.format, WORKSPACE_BUNDLE_FORMAT);
    assert.equal(parsed.bundle.projects.length, 2);

    resetMemoryWorkspaceStoreForTests();
    assert.equal((await listWorkspaceProjects()).length, 0);

    const imported = await importProjectsBundleJson(bundleText);
    assert.equal(imported.importedCount, 2);
    assert.ok(imported.firstProject);
    assert.equal((await listWorkspaceProjects()).length, 2);
  });

  await check('5. File System Access API in-place Ctrl+S write helper', async () => {
    let written = '';
    let closed = false;
    const mockHandle: LocalDiskFileHandle = {
      kind: 'file',
      name: 'my_chip.vlsi.json',
      getFile: async () => new File([written], 'my_chip.vlsi.json'),
      queryPermission: async () => 'granted',
      requestPermission: async () => 'granted',
      createWritable: async () => ({
        write: async (data) => {
          written = String(data);
        },
        close: async () => {
          closed = true;
        },
      }),
    };

    const p = buildStoredWorkspaceProject({
      id: generateProjectId(),
      name: 'Disk_Synced_Chip',
      version: '1.9.0',
      cellName: inv.name,
      tech: sky130,
      boxes: inv.boxes,
      labels: inv.labels,
      instances: [],
      cellLibrary: {},
      mosfetCount: 2,
      currentExampleId: inv.id,
      linkedFileName: 'my_chip.vlsi.json',
    });

    const ok = await saveProjectToDiskHandle(mockHandle, p.payload);
    assert.equal(ok, true);
    assert.equal(closed, true);
    const reparsed = parseProjectJsonText(written);
    assert.ok(reparsed && reparsed.kind === 'single');
    assert.equal(reparsed.project.projectName, 'Disk_Synced_Chip');
  });

  await check('6. Storage stats, slugs, and EN/TR relative timestamps', async () => {
    const projects = await listWorkspaceProjects();
    const stats = computeWorkspaceStorageStats(projects);
    assert.equal(stats.projectCount, 2);
    assert.ok(stats.estimatedBytes > 100);
    assert.ok(formatStorageBytes(stats.estimatedBytes).includes('KB') || formatStorageBytes(stats.estimatedBytes).includes('B'));
    assert.equal(sanitizeFileSlug('Lab 4: Miller OTA!'), 'lab_4_miller_ota');
    assert.equal(formatRelativeTimestamp(995_000, 'en', 1_000_000), 'Just now');
    assert.equal(formatRelativeTimestamp(995_000, 'tr', 1_000_000), 'Az önce');
    assert.equal(formatRelativeTimestamp(820_000, 'en', 1_000_000), '3m ago');
    assert.equal(formatRelativeTimestamp(820_000, 'tr', 1_000_000), '3 dk önce');
  });

  await check('7. OAuth2 PKCE RFC 7636 S256 verifier & SHA-256 challenge generation', async () => {
    const verifier = generateRandomVerifier(32);
    assert.ok(verifier.length >= 43, 'base64url(32 bytes) >= 43 chars');
    assert.equal(/[+/=]/.test(verifier), false, 'strictly URL-safe base64url');

    // RFC 7636 Appendix B known test vector:
    // verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"
    // expected challenge = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"
    const rfcChallenge = await sha256CodeChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk');
    assert.equal(rfcChallenge, 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
  });

  await check('8. Bidirectional Cloud Sync reconciler (push local-only, push local-newer, pull remote-newer, pull remote-only, skip unchanged)', async () => {
    resetMemoryWorkspaceStoreForTests();

    const makeProj = (id: string, name: string, updatedAt: number, cellName: string, remoteId?: string) =>
      buildStoredWorkspaceProject({
        id,
        name,
        version: '1.9.0',
        cellName,
        tech: sky130,
        boxes: inv.boxes,
        labels: inv.labels,
        instances: [],
        cellLibrary: {},
        mosfetCount: 2,
        currentExampleId: 'custom',
        createdAt: updatedAt - 1000,
        updatedAt,
        cloudSync: remoteId
          ? { provider: 'dropbox', remoteId, remotePath: `/${sanitizeFileSlug(name)}.vlsi.json`, lastSyncedAt: updatedAt }
          : undefined,
      });

    // Local projects:
    // A: local-only -> should PUSH
    // B: local newer than remote -> should PUSH
    // C: remote newer than local -> should PULL
    // D: same timestamp (within 3s tolerance) -> should UNCHANGED
    const locA = makeProj('p_a', 'Local_Only_ALU', 50_000, 'ALU_LOCAL');
    const locB = makeProj('p_b', 'Edited_Locally_OTA', 90_000, 'OTA_NEW_LOCAL', 'rem_b');
    const locC = makeProj('p_c', 'Edited_In_Lab_CPU', 40_000, 'CPU_OLD_LOCAL', 'rem_c');
    const locD = makeProj('p_d', 'Already_Synced_INV', 60_000, 'INV_SAME', 'rem_d');

    const remoteStore = new Map<string, { file: CloudRemoteFile; payload: LayoutProject }>();
    remoteStore.set('rem_b', {
      file: { provider: 'dropbox', remoteId: 'rem_b', name: 'edited_locally_ota.vlsi.json', remotePath: '/edited_locally_ota.vlsi.json', modifiedAt: 70_000 },
      payload: makeProj('p_b', 'Edited_Locally_OTA', 70_000, 'OTA_OLD_REMOTE', 'rem_b').payload,
    });
    remoteStore.set('rem_c', {
      file: { provider: 'dropbox', remoteId: 'rem_c', name: 'edited_in_lab_cpu.vlsi.json', remotePath: '/edited_in_lab_cpu.vlsi.json', modifiedAt: 95_000 },
      payload: makeProj('p_c', 'Edited_In_Lab_CPU', 95_000, 'CPU_FRESH_LAB', 'rem_c').payload,
    });
    remoteStore.set('rem_d', {
      file: { provider: 'dropbox', remoteId: 'rem_d', name: 'already_synced_inv.vlsi.json', remotePath: '/already_synced_inv.vlsi.json', modifiedAt: 61_200 },
      payload: locD.payload,
    });
    // E: remote-only -> should PULL into IndexedDB
    remoteStore.set('rem_e', {
      file: { provider: 'dropbox', remoteId: 'rem_e', name: 'lab_sram_6t.vlsi.json', remotePath: '/lab_sram_6t.vlsi.json', modifiedAt: 85_000 },
      payload: makeProj('p_e', 'Lab_SRAM_6T', 85_000, 'SRAM_6T_LAB', 'rem_e').payload,
    });

    const mockAdapter: CloudProviderAdapter = {
      provider: 'dropbox',
      listFiles: async () => Array.from(remoteStore.values()).map((v) => v.file),
      uploadProject: async (_s, proj) => {
        const rid = proj.cloudSync?.remoteId || `rem_new_${proj.id}`;
        const fname = `${sanitizeFileSlug(proj.name)}.vlsi.json`;
        const file: CloudRemoteFile = {
          provider: 'dropbox',
          remoteId: rid,
          name: fname,
          remotePath: `/${fname}`,
          modifiedAt: proj.updatedAt,
        };
        remoteStore.set(rid, { file, payload: proj.payload });
        return file;
      },
      downloadProject: async (_s, remoteFile) => {
        const entry = remoteStore.get(remoteFile.remoteId);
        if (!entry) throw new Error('missing remote');
        return entry.payload;
      },
      deleteFile: async (_s, remoteFile) => remoteStore.delete(remoteFile.remoteId),
    };

    const session: CloudSession = {
      provider: 'dropbox',
      accessToken: 'test-token',
      expiresAt: Date.now() + 3600_000,
      accountEmail: 'student@bilgi.edu.tr',
    };

    const summary = await syncWorkspaceWithCloud(
      session,
      [locA, locB, locC, locD],
      sky130,
      mockAdapter
    );

    assert.equal(summary.errors.length, 0);
    assert.equal(summary.pushed, 2, 'locA (local-only) + locB (local-newer)');
    assert.equal(summary.pulled, 2, 'locC (remote-newer) + rem_e (remote-only)');
    assert.equal(summary.unchanged, 1, 'locD within 3s clock-skew tolerance');
    assert.equal(summary.updatedProjects.length, 5);

    const updatedC = summary.updatedProjects.find((p) => p.id === 'p_c');
    assert.equal(updatedC?.cellName, 'CPU_FRESH_LAB', 'pulled fresher cloud revision');

    const pulledE = summary.updatedProjects.find((p) => p.name === 'Lab_SRAM_6T');
    assert.ok(pulledE, 'remote-only project added locally');
    assert.equal(pulledE?.cloudSync?.provider, 'dropbox');

    const pushedB = remoteStore.get('rem_b');
    assert.equal(pushedB?.payload.cellName, 'OTA_NEW_LOCAL', 'pushed fresher local revision');

    // Second consecutive sync must be 100% unchanged (idempotent!)
    const summary2 = await syncWorkspaceWithCloud(
      session,
      summary.updatedProjects,
      sky130,
      mockAdapter
    );
    assert.equal(summary2.pushed, 0);
    assert.equal(summary2.pulled, 0);
    assert.equal(summary2.unchanged, 5);
  });

  console.log(`\nALL ${passed}/${passed} PROJECT WORKSPACE & CLOUD SYNC TESTS PASSED!\n`);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
