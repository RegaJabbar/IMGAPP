import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addRecentSearch,
  buildHomeSiteSearchUrl,
  calculateProgressPercent,
  extractFilenameFromUrl,
  extractHomeSearchQuery,
  formatBytes,
  isAllowedHomeSiteUrl,
  isLikelyDownloadUrl,
  normalizeUserInputUrl,
  removeRecentSearch,
  sanitizeFilename,
  validateExternalUrl,
} from './urlRules';

test('validateExternalUrl accepts public https URLs and blocks private IPs', () => {
  const ok = validateExternalUrl('https://imgytb.blogspot.com/');
  assert.equal(ok.valid, true);

  const localhost = validateExternalUrl('http://localhost:3000/test');
  assert.equal(localhost.valid, false);

  const privateIp = validateExternalUrl('http://192.168.1.1/admin');
  assert.equal(privateIp.valid, false);

  const ftp = validateExternalUrl('ftp://example.com/file.zip');
  assert.equal(ftp.valid, false);
});

test('normalizeUserInputUrl formats domains and search queries', () => {
  assert.equal(
    normalizeUserInputUrl('imgytb.blogspot.com'),
    'https://imgytb.blogspot.com'
  );
  assert.equal(
    normalizeUserInputUrl('https://example.com/app.apk'),
    'https://example.com/app.apk'
  );
  assert.equal(
    normalizeUserInputUrl('pes 2018 android'),
    'https://www.google.com/search?q=pes%202018%20android'
  );
});

test('isAllowedHomeSiteUrl permits only imgytb.blogspot.com pages', () => {
  assert.equal(isAllowedHomeSiteUrl('https://imgytb.blogspot.com/'), true);
  assert.equal(
    isAllowedHomeSiteUrl(
      'https://imgytb.blogspot.com/2026/11/prince-of-persia-sands-of-time-ported.html?m=1'
    ),
    true
  );
  assert.equal(isAllowedHomeSiteUrl('https://www.google.com/'), false);
  assert.equal(isAllowedHomeSiteUrl('https://www.blogger.com/'), false);
  assert.equal(
    isAllowedHomeSiteUrl('https://imgytb.blogspot.com.evil.com/'),
    false
  );
  assert.equal(isAllowedHomeSiteUrl('http://localhost:3000/'), false);
});

test('isLikelyDownloadUrl identifies APK, archives, media, and attachment headers', () => {
  assert.equal(
    isLikelyDownloadUrl('https://dl.apkvision.org/pes-2018/PES-2018-full.apk'),
    true
  );
  assert.equal(
    isLikelyDownloadUrl('https://dl.apkvision.net/pes-2018/PES-2018.7z'),
    true
  );
  assert.equal(
    isLikelyDownloadUrl('https://example.com/page', 'text/html'),
    false
  );
  assert.equal(
    isLikelyDownloadUrl(
      'https://example.com/get?id=5',
      'application/octet-stream',
      'attachment; filename="game.zip"'
    ),
    true
  );
});

test('extractFilenameFromUrl prefers Content-Disposition then path segment', () => {
  assert.equal(
    extractFilenameFromUrl(
      'https://example.com/dl?id=4',
      'attachment; filename="PES-2018.apk"'
    ),
    'PES-2018.apk'
  );
  assert.equal(
    extractFilenameFromUrl(
      'https://dl.apkvision.net/pes-2018/PES-2018-apkvision.7z'
    ),
    'PES-2018-apkvision.7z'
  );
  assert.equal(
    extractFilenameFromUrl(
      'https://dlc.coolrom.com/roms/ps2/Prince%20of%20Persia%20-%20The%20Sands%20of%20Time.7z/GrqS32Xc/1795375143/1024/2/?r=%2Froms%2Fps2%2F71024%2FPrince.php'
    ),
    'Prince of Persia - The Sands of Time.7z'
  );
  assert.equal(
    isLikelyDownloadUrl(
      'https://drive.google.com/file/d/1CUnLgs7zG9pr5i3rohcqIp7OBvY2Iegp/view?usp=sharing'
    ),
    true
  );
  assert.equal(sanitizeFilename('my:bad/file*name?.apk'), 'my_bad_file_name_.apk');
});

test('formatBytes and calculateProgressPercent compute expected values', () => {
  assert.equal(formatBytes(0), '0 B');
  assert.equal(formatBytes(1536), '1.5 KB');
  assert.equal(formatBytes(5 * 1024 * 1024), '5.0 MB');
  assert.equal(calculateProgressPercent(50, 200), 25);
  assert.equal(calculateProgressPercent(250, 200), 100);
  assert.equal(calculateProgressPercent(50, null), 0);
});

test('buildHomeSiteSearchUrl and extractHomeSearchQuery stay locked to imgytb.blogspot.com', () => {
  assert.equal(buildHomeSiteSearchUrl(''), 'https://imgytb.blogspot.com/');
  assert.equal(buildHomeSiteSearchUrl('   '), 'https://imgytb.blogspot.com/');
  assert.equal(
    buildHomeSiteSearchUrl('GTA V Mobile'),
    'https://imgytb.blogspot.com/search?q=GTA%20V%20Mobile'
  );
  assert.equal(
    buildHomeSiteSearchUrl('https://google.com/'),
    'https://imgytb.blogspot.com/search?q=https%3A%2F%2Fgoogle.com%2F'
  );
  assert.equal(
    isAllowedHomeSiteUrl(buildHomeSiteSearchUrl('Prince of Persia & Co')),
    true
  );
  assert.equal(
    extractHomeSearchQuery('https://imgytb.blogspot.com/search?q=GTA%20V'),
    'GTA V'
  );
  assert.equal(
    extractHomeSearchQuery('https://imgytb.blogspot.com/2026/11/post.html'),
    ''
  );
  assert.equal(
    extractHomeSearchQuery('https://google.com/search?q=GTA'),
    ''
  );
});

test('addRecentSearch and removeRecentSearch deduplicate, order, and cap history', () => {
  let history: string[] = [];
  history = addRecentSearch(history, '  GTA V  ');
  history = addRecentSearch(history, 'PES 2018');
  history = addRecentSearch(history, '   ');
  history = addRecentSearch(history, 'gta v');
  assert.deepEqual(history, ['gta v', 'PES 2018']);

  for (const q of ['COD', 'FC 27', 'Prince', 'Mirage', 'Extra']) {
    history = addRecentSearch(history, q, 5);
  }
  assert.equal(history.length, 5);
  assert.equal(history[0], 'Extra');

  history = removeRecentSearch(history, 'fc 27');
  assert.equal(history.includes('FC 27'), false);
});
