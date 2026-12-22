import assert from 'node:assert/strict';
import test from 'node:test';
import QRCode from 'qrcode';
import sharp from 'sharp';
import { deviceIcon } from '../src/infrastructure/reports/deviceIcon.js';
import { renderDeviceLabel } from '../src/infrastructure/reports/deviceLabel.js';

test('registered types take precedence over legacy names and port descriptions', () => {
  const icon = (deviceType) => deviceIcon({ deviceType });
  assert.deepEqual(deviceIcon({ deviceType: 'SERVER', name: 'كاميرا' }), icon('SERVER'));
  assert.deepEqual(deviceIcon({ deviceType: 'UPS', connectedDeviceType: 'IP Phone' }), icon('IP_PHONE'));
  assert.deepEqual(deviceIcon({ deviceType: 'OTHER', name: 'جهاز بصمة' }), icon('FINGERPRINT'));
  assert.deepEqual(deviceIcon({ deviceType: 'OTHER', name: 'لوحة إنذار الحريق' }), icon('FIRE_ALARM'));
});

test('thermal labels have distinct icons and preserve every QR pixel including the quiet zone', async () => {
  const url = 'https://example.org/d/0123456789abcdef0123456789abcdef';
  const scale = Math.floor(496 / (QRCode.create(url, { errorCorrectionLevel: 'M' }).modules.size + 8));
  const qr = await QRCode.toBuffer(url, { errorCorrectionLevel: 'M', margin: 4, scale });
  const { data, info } = await sharp(qr).greyscale().raw().toBuffer({ resolveWithObject: true });
  const offset = Math.floor(360 - info.width / 2);
  const types = [
    'CAMERA',
    'SWITCH',
    'ROUTER',
    'NVR',
    'IP_PHONE',
    'SERVER',
    'ACCESS_POINT',
    'FINGERPRINT',
    'FIRE_ALARM',
  ];
  const icons = new Set();
  for (const deviceType of types) {
    const device = {
      deviceType,
      shortId: 'DP-001',
      name: 'جهاز الطابق الأول '.repeat(5),
      _id: '6812a87bd0ca142576f133aa',
    };
    const { png, pdf } = await renderDeviceLabel(device, url);
    assert.ok(Buffer.from(pdf, 'base64').toString('ascii', 0, 5) === '%PDF-');
    const image = sharp(Buffer.from(png, 'base64'));
    const { width, height } = await image.metadata();
    assert.deepEqual([width, height], [960, 720]);
    const crop = (area) => image.clone().extract(area).greyscale().raw().toBuffer();
    assert.deepEqual(
      await crop({
        left: Math.floor((506 - info.width) / 2),
        top: offset,
        width: info.width,
        height: info.height,
      }),
      data,
    );
    const icon = await crop({ left: 536, top: 231, width: 142, height: 188 });
    assert.ok(icon.includes(0) && icon.every((pixel) => pixel === 0 || pixel === 255));
    icons.add(icon.toString('base64'));
  }
  assert.equal(icons.size, types.length);
});

test('all three thermal sizes produce a single exact-size PDF and a monochrome preview', async () => {
  const device = { deviceType: 'ACCESS_POINT', shortId: 'DP-100035' };
  const url = 'https://example.org/d/0123456789abcdef0123456789abcdef';
  for (const width of [40, 50, 60]) {
    const { png, pdf } = await renderDeviceLabel(device, url, width);
    const { data, info } = await sharp(Buffer.from(png, 'base64'))
      .greyscale()
      .raw()
      .toBuffer({ resolveWithObject: true });
    assert.deepEqual([info.width, info.height], [width * 24, 720]);
    assert.ok(data.every((p) => p === 0 || p === 255));
    const split = 506 + (width - 40) * 10;
    const pixel = (x, y) => data[y * info.width + x];
    const center = (info.width + split) / 2;
    for (const y of [50, 350, 668]) assert.equal(pixel(split, y), 0);
    for (const y of [438, 563, 672]) assert.equal(pixel(center, y), 0);
    for (const y of [430, 448, 552, 681]) assert.equal(pixel(center, y), 255);
    const sheets = [
      ...Buffer.from(pdf, 'base64')
        .toString('latin1')
        .matchAll(/\/MediaBox\s*\[0 0 ([\d.]+) ([\d.]+)\]/g),
    ];
    assert.equal(sheets.length, 1);
    for (const [idx, mm] of [
      [1, width],
      [2, 30],
    ])
      assert.ok(Math.abs((Number(sheets[0][idx]) * 25.4) / 72 - mm) < 0.001);
  }
  await assert.rejects(renderDeviceLabel(device, url, 55), RangeError);
});
