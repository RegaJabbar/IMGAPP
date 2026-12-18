import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildGoogleDriveDirectUrl,
  extractCoolRomPageUrl,
  extractFreshCoolRomCdnUrl,
  extractGoogleDriveConfirmUrl,
  extractGoogleDriveFileId,
  extractMediaFireDirectUrl,
  isGenericPlaceholderFilename,
  normalizeDirectHostUrl,
  resolveAuthoritativeFilename,
} from './downloadResolver';

test('extractGoogleDriveFileId handles view, uc, open, and usercontent URLs', () => {
  assert.equal(
    extractGoogleDriveFileId(
      'https://drive.google.com/file/d/1CUnLgs7zG9pr5i3rohcqIp7OBvY2Iegp/view?usp=sharing'
    ),
    '1CUnLgs7zG9pr5i3rohcqIp7OBvY2Iegp'
  );
  assert.equal(
    extractGoogleDriveFileId(
      'https://drive.google.com/uc?export=download&id=1ohJr9OLohOwK9Q8l-7zZW3UVoBTuQiZc'
    ),
    '1ohJr9OLohOwK9Q8l-7zZW3UVoBTuQiZc'
  );
  assert.equal(
    extractGoogleDriveFileId(
      'https://drive.google.com/drive/folders/1abcdefghiJKLMN'
    ),
    null
  );
  assert.equal(
    normalizeDirectHostUrl(
      'https://drive.google.com/file/d/1CUnLgs7zG9pr5i3rohcqIp7OBvY2Iegp/view?usp=sharing'
    ),
    buildGoogleDriveDirectUrl('1CUnLgs7zG9pr5i3rohcqIp7OBvY2Iegp')
  );
});

test('extractGoogleDriveConfirmUrl extracts download-form hidden inputs', () => {
  const html = `
    <form id="download-form" action="https://drive.usercontent.google.com/download" method="get">
      <input type="hidden" name="id" value="1CUnLgs7zG9pr5i3rohcqIp7OBvY2Iegp">
      <input type="hidden" name="export" value="download">
      <input type="hidden" name="confirm" value="t">
      <input type="hidden" name="uuid" value="abc-123">
    </form>
  `;
  const resolved = extractGoogleDriveConfirmUrl(
    html,
    'https://drive.usercontent.google.com/download?id=1CUnLgs7zG9pr5i3rohcqIp7OBvY2Iegp'
  );
  assert.equal(
    resolved,
    'https://drive.usercontent.google.com/download?id=1CUnLgs7zG9pr5i3rohcqIp7OBvY2Iegp&export=download&confirm=t&uuid=abc-123'
  );
});

test('CoolROM resolver extracts ?r= page and fresh dlc.coolrom.com link', () => {
  const expiredUrl =
    'https://dlc.coolrom.com/roms/ps2/Prince%20of%20Persia%20-%20The%20Sands%20of%20Time.7z/GrqS32XcTjhb/1795375143/1024/2/?r=%2Froms%2Fps2%2F71024%2FPrince_of_Persia_-_The_Sands_of_Time.php';
  assert.equal(
    extractCoolRomPageUrl(expiredUrl),
    'https://coolrom.com.au/roms/ps2/71024/Prince_of_Persia_-_The_Sands_of_Time.php'
  );
  const sampleHtml =
    '<a href="https://dlc.coolrom.com/roms/ps2/Prince%20of%20Persia%20-%20The%20Sands%20of%20Time.7z/FRESH/1797202773/1024/1/?r=%2Froms%2Fps2%2F71024%2FPrince_of_Persia_-_The_Sands_of_Time.php">Download</a>';
  assert.ok(extractFreshCoolRomCdnUrl(sampleHtml)?.includes('/FRESH/'));
});

test('extractMediaFireDirectUrl pulls direct download link', () => {
  const html =
    '<a id="downloadButton" href="https://download1234.mediafire.com/abc/game.apk">Download</a>';
  assert.equal(
    extractMediaFireDirectUrl(html),
    'https://download1234.mediafire.com/abc/game.apk'
  );
});

test('resolveAuthoritativeFilename prioritizes Content-Disposition and ignores placeholder names', () => {
  assert.equal(isGenericPlaceholderFilename('view'), true);
  assert.equal(isGenericPlaceholderFilename('download'), true);
  assert.equal(isGenericPlaceholderFilename('2'), true);
  assert.equal(isGenericPlaceholderFilename('GTA-V Mobile.apk'), false);

  const res = resolveAuthoritativeFilename({
    url: 'https://drive.usercontent.google.com/download?id=123&export=download&confirm=t',
    contentDisposition: 'attachment; filename="GTA-V Mobile.apk"',
    currentFilename: 'download',
  });
  assert.deepEqual(res, {
    filename: 'GTA-V Mobile.apk',
    fromContentDisposition: true,
  });
});
