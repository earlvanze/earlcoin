import test from 'node:test';
import assert from 'node:assert/strict';
import { getLaunchAssetMedia, withLaunchAssetMedia } from '../src/lib/launchAssetMedia.js';

test('reviewed launch assets use local media without replacing catalog imagery', () => {
  assert.deepEqual(getLaunchAssetMedia({ assetUnit: 'LUNADOME' }), {
    imageUrl: '/assets/lunadome/dome-day-drone.webp', source: 'lunadome.com',
  });
  assert.equal(withLaunchAssetMedia({ assetUnit: 'ECSOLAR' }).thumbnail, '/assets/ecsolar/ecsolar-array.webp');
  assert.equal(withLaunchAssetMedia({ assetUnit: 'ECSOLAR', thumbnail: 'https://catalog.example/image.jpg' }).thumbnail, 'https://catalog.example/image.jpg');
});
