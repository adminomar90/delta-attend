import assert from 'node:assert/strict';
import test from 'node:test';
import QRCode from 'qrcode';
import sharp from 'sharp';
import { labelGeometry, portableCalibration } from '../../../shared/deviceLabels.mjs';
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
  const fit = 26 / 30;
  const scale = Math.floor(
    (496 * fit) / (QRCode.create(url, { errorCorrectionLevel: 'M' }).modules.size + 8),
  );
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
        left: 64 + Math.round(253 * fit) - Math.floor(info.width / 2),
        top: offset,
        width: info.width,
        height: info.height,
      }),
      data,
    );
    const icon = await crop({ left: 528, top: 222, width: 116, height: 147 });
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
    const fit = 26 / 30;
    const pixel = (x, y) =>
      data[(48 + Math.round(y * fit)) * info.width + Math.round(width * 12 * (1 - fit) + x * fit)];
    const center = (info.width + split) / 2;
    for (const y of [50, 350, 595]) assert.equal(pixel(split, y), 0);
    for (const y of [378, 489, 600]) assert.equal(pixel(center, y), 0);
    for (const y of [370, 386, 480, 609]) assert.equal(pixel(center, y), 255);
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

test('router ID and full frame stay clear of the bottom and right edges on portable rolls', async () => {
  for (const width of [40, 50, 60])
    for (const calibration of [undefined, portableCalibration]) {
      const { png } = await renderDeviceLabel(
        { deviceType: 'ROUTER', shortId: 'DP-002' },
        'https://example.org/d/0123456789abcdef0123456789abcdef',
        width,
        calibration,
      );
      const { data, info } = await sharp(Buffer.from(png, 'base64'))
        .resize(width * 8)
        .threshold(160)
        .greyscale()
        .raw()
        .toBuffer({ resolveWithObject: true });
      const { ratio, left, top } = labelGeometry(width, calibration);
      const start = Math.ceil((left + (506 + (width - 40) * 10 + 15) * ratio) / 3);
      const bottom = Math.round((top + 600 * ratio) / 3);
      const row = (y) => data.subarray(y * info.width + start, (y + 1) * info.width);
      const margin = calibration ? 7 : 6;
      assert.ok(row(bottom).filter((v) => v === 0).length > 60);
      assert.ok(row(bottom - 15).includes(0));
      for (let y = 0; y < info.height; y++) {
        assert.ok(
          !row(y)
            .subarray(-4 * 8)
            .includes(0),
        );
        if (y >= info.height - margin * 8) assert.ok(!row(y).includes(0));
      }
    }
});

test('calibration keeps every black dot at least 2 mm inside the paper without cropping or rescaling during translation', async () => {
  const device = { deviceType: 'SWITCH', shortId: 'DP-013' };
  const url = 'https://example.org/d/0123456789abcdef0123456789abcdef';
  for (const width of [40, 50, 60])
    for (const scale of [70, 85, 100]) {
      let reference;
      for (const sign of [0, -1, 1]) {
        const calibration = { scale, offsetX: 100 * sign, offsetY: 100 * sign };
        const layout = labelGeometry(width, calibration);
        const { png } = await renderDeviceLabel(device, url, width, calibration);
        const { data, info } = await sharp(Buffer.from(png, 'base64'))
          .greyscale()
          .raw()
          .toBuffer({ resolveWithObject: true });
        assert.deepEqual([info.width, info.height], [width * 24, 720]);
        let left = info.width,
          top = info.height,
          right = 0,
          bottom = 0,
          count = 0;
        for (let idx = 0; idx < data.length; idx++)
          if (data[idx] === 0) {
            const x = idx % info.width,
              y = Math.floor(idx / info.width);
            left = Math.min(left, x);
            top = Math.min(top, y);
            right = Math.max(right, x);
            bottom = Math.max(bottom, y);
            count++;
          }
        assert.ok(Math.min(left, top, info.width - 1 - right, info.height - 1 - bottom) >= 48);
        assert.ok(count > 0);
        if (!sign) {
          assert.ok(Math.abs(layout.left + layout.artWidth / 2 - info.width / 2) <= 0.5);
          assert.ok(Math.abs(layout.top + layout.artHeight / 2 - info.height / 2) <= 0.5);
          reference = { left, top, count };
        } else {
          assert.equal(count, reference.count);
          assert.ok(Math.abs(left - reference.left - sign * layout.maxX * 24) <= 1);
          assert.ok(Math.abs(top - reference.top - sign * layout.maxY * 24) <= 1);
        }
      }
    }
  for (const scale of [69, 101, NaN])
    assert.throws(() => labelGeometry(40, { scale, offsetX: 0, offsetY: 0 }), RangeError);
});
