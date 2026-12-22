import assert from 'node:assert/strict';
import test from 'node:test';
import QRCode from 'qrcode';
import sharp from 'sharp';
import { deviceIcon } from '../src/infrastructure/reports/deviceIcon.js';
import { renderDeviceLabel } from '../src/infrastructure/reports/deviceLabel.js';

test('registered types take precedence over legacy names and port descriptions', () => {
  const icon = deviceType => deviceIcon({ deviceType });
  assert.deepEqual(deviceIcon({ deviceType: 'SERVER', name: 'كاميرا' }), icon('SERVER'));
  assert.deepEqual(deviceIcon({ deviceType: 'UPS', connectedDeviceType: 'IP Phone' }), icon('IP_PHONE'));
  assert.deepEqual(deviceIcon({ deviceType: 'OTHER', name: 'جهاز بصمة' }), icon('FINGERPRINT'));
  assert.deepEqual(deviceIcon({ deviceType: 'OTHER', name: 'لوحة إنذار الحريق' }), icon('FIRE_ALARM'));
});

test('thermal labels have distinct icons and preserve every QR pixel including the quiet zone', async () => {
  const url = 'https://example.org/d/0123456789abcdef0123456789abcdef';
  const scale = Math.floor(576 / (QRCode.create(url, { errorCorrectionLevel: 'M' }).modules.size + 8));
  const qr = await QRCode.toBuffer(url, { errorCorrectionLevel: 'M', margin: 4, scale });
  const { data, info } = await sharp(qr).greyscale().raw().toBuffer({ resolveWithObject: true });
  const offset = Math.floor(300 - info.width / 2);
  const types = ['CAMERA', 'SWITCH', 'ROUTER', 'NVR', 'IP_PHONE', 'SERVER', 'ACCESS_POINT', 'FINGERPRINT', 'FIRE_ALARM'];
  const icons = new Set();
  for (const deviceType of types) {
    const device = { deviceType, name: 'جهاز الطابق الأول '.repeat(5), _id: '6812a87bd0ca142576f133aa' };
    const { png, pdf } = await renderDeviceLabel(device, url);
    assert.ok(Buffer.from(pdf, 'base64').toString('ascii', 0, 5) === '%PDF-');
    const image = sharp(Buffer.from(png, 'base64'));
    const { width, height } = await image.metadata();
    assert.deepEqual([width, height], [960, 720]);
    const crop = area => image.clone().extract(area).greyscale().raw().toBuffer();
    assert.deepEqual(await crop({ left: offset, top: offset, width: info.width, height: info.height }), data);
    const icon = await crop({ left: 690, top: 143, width: 144, height: 144 });
    assert.ok(icon.includes(0) && icon.every(pixel => pixel === 0 || pixel === 255));
    icons.add(icon.toString('base64'));
  }
  assert.equal(icons.size, types.length);
});
