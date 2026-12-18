import test from 'node:test';
import assert from 'node:assert/strict';
import type {DownloadItem, FolderItem} from '../types/app';
import {
  calculateEtaSeconds,
  computeByteRanges,
  createCustomFolder,
  filterAndSortDownloads,
  formatEta,
  parseBatchUrls,
  suggestFolderForFilename,
} from './downloadLogic';

test('computeByteRanges splits large files evenly across threads', () => {
  const segs = computeByteRanges(10 * 1024 * 1024, 4);
  assert.equal(segs.length, 4);
  assert.equal(segs[0].start, 0);
  assert.equal(segs[3].end, 10 * 1024 * 1024 - 1);
  for (let i = 1; i < segs.length; i++) {
    assert.equal(segs[i].start, segs[i - 1].end + 1);
  }
});

test('computeByteRanges falls back to 1 thread for small files', () => {
  const segs = computeByteRanges(100 * 1024, 8);
  assert.equal(segs.length, 1);
  assert.equal(segs[0].start, 0);
  assert.equal(segs[0].end, 100 * 1024 - 1);
});

test('calculateEtaSeconds and formatEta compute readable ETA', () => {
  assert.equal(calculateEtaSeconds(500, 1500, 500), 2);
  assert.equal(calculateEtaSeconds(1500, 1500, 500), null);
  assert.equal(formatEta(45), '45s');
  assert.equal(formatEta(125), '2m 5s');
  assert.equal(formatEta(3660), '1h 1m');
});

test('createCustomFolder creates unique folder items and reuses duplicates', () => {
  const existing: FolderItem[] = [
    {id: 'games', name: 'Games & APKs', isBuiltIn: true, createdAt: 0},
  ];
  const created = createCustomFolder('PS2 ROMs', existing);
  assert.ok(created);
  assert.equal(created.name, 'PS2 ROMs');
  assert.equal(created.isBuiltIn, false);
  assert.ok(created.id.startsWith('custom_ps2-roms_'));

  const dup = createCustomFolder('  games & apks  ', existing);
  assert.equal(dup?.id, 'games');
});

test('parseBatchUrls filters invalid URLs and deduplicates valid ones', () => {
  const urls = parseBatchUrls(`
    https://example.com/a.apk
    not-a-url
    http://127.0.0.1/secret.zip
    https://example.com/a.apk
    https://dl.apkvision.net/game.7z
  `);
  assert.deepEqual(urls, [
    'https://example.com/a.apk',
    'https://dl.apkvision.net/game.7z',
  ]);
});

test('suggestFolderForFilename matches APK, media, and document extensions', () => {
  assert.equal(suggestFolderForFilename('COD-BO3.apk'), 'games');
  assert.equal(suggestFolderForFilename('gameplay.mp4'), 'media');
  assert.equal(suggestFolderForFilename('manual.pdf'), 'documents');
  assert.equal(suggestFolderForFilename('data.bin'), 'general');
});

test('filterAndSortDownloads filters by folder, status, search and sorts accurately', () => {
  const items: DownloadItem[] = [
    {
      id: '1',
      url: 'https://a.com/z.apk',
      filename: 'z-game.apk',
      folder: 'games',
      mimeType: 'application/vnd.android.package-archive',
      status: 'completed',
      downloadedBytes: 500,
      totalBytes: 500,
      speedBytesPerSec: 0,
      etaSeconds: null,
      progress: 100,
      threads: 4,
      resumable: true,
      retryCount: 0,
      createdAt: 100,
      completedAt: 200,
      hasLocalBlob: true,
    },
    {
      id: '2',
      url: 'https://a.com/a.mp4',
      filename: 'alpha-clip.mp4',
      folder: 'media',
      mimeType: 'video/mp4',
      status: 'paused',
      downloadedBytes: 200,
      totalBytes: 1000,
      speedBytesPerSec: 0,
      etaSeconds: null,
      progress: 20,
      threads: 2,
      resumable: true,
      retryCount: 0,
      createdAt: 300,
      completedAt: null,
      hasLocalBlob: false,
    },
  ];

  assert.equal(
    filterAndSortDownloads(items, {
      statusFilter: 'paused',
      folderFilter: 'all',
      searchQuery: '',
      sortBy: 'newest',
    }).length,
    1
  );

  const bySize = filterAndSortDownloads(items, {
    statusFilter: 'all',
    folderFilter: 'all',
    searchQuery: '',
    sortBy: 'size',
  });
  assert.equal(bySize[0].id, '2');

  const byName = filterAndSortDownloads(items, {
    statusFilter: 'all',
    folderFilter: 'all',
    searchQuery: 'alpha',
    sortBy: 'name',
  });
  assert.equal(byName.length, 1);
  assert.equal(byName[0].id, '2');
});
