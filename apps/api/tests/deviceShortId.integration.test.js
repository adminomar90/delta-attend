import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import express from 'express';
import { NetworkDeviceModel as Device } from '../src/infrastructure/db/models/NetworkDeviceModel.js';
import { CounterModel } from '../src/infrastructure/db/models/CounterModel.js';

test(
  'migration, immutable serials, lookup and QR continuity',
  { skip: process.env.TEST_DEVICE_IDS !== '1' },
  async (ctx) => {
    const db = 'dp_test_devices_' + randomBytes(12).toString('hex');
    process.env.MONGO_URI = 'mongodb://127.0.0.1:27017/' + db;
    process.env.JWT_SECRET = randomBytes(32).toString('hex');
    process.env.DEVICE_QR_ORIGIN = 'https://example.org';
    const { deviceLabel, findDeviceByIdentifier } =
      await import('../src/presentation/controllers/deviceQrController.js');
    await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 3000 });
    const app = express();
    app.use(express.json());
    app.get('/lookup/:identifier', findDeviceByIdentifier);
    app.post('/:id/label', deviceLabel);
    app.use((err, req, res, next) => res.sendStatus(err.statusCode || 500));
    const server = app.listen(0, '127.0.0.1');
    ctx.after(async () => {
      server.close();
      assert.equal(mongoose.connection.name, db);
      await mongoose.connection.dropDatabase();
      await mongoose.disconnect();
    });
    await new Promise((resolve) => server.once('listening', resolve));
    const root = 'http://127.0.0.1:' + server.address().port;
    const attrs = {
      name: 'unit',
      deviceType: 'CAMERA',
      createdBy: new mongoose.Types.ObjectId(),
      branch: new mongoose.Types.ObjectId(),
      customer: new mongoose.Types.ObjectId(),
    };
    const qrToken = randomBytes(24).toString('base64url');
    const a = { ...attrs, qrToken, createdAt: new Date(1), updatedAt: new Date(2) };
    const b = { ...attrs, qrToken: null, createdAt: new Date(3) };
    await Device.collection.insertMany([b, a]);
    await Device.backfillShortIds();
    await Device.backfillShortIds();
    const migrated = await Device.collection.findOne({ _id: a._id });
    assert.deepEqual(migrated, { ...a, shortId: 'DP-001' });
    assert.deepEqual(await Device.collection.findOne({ _id: b._id }), { ...b, shortId: 'DP-002' });
    const created = await Device.create({ ...attrs, shortId: 'DP-888' });
    assert.equal(created.shortId, 'DP-003');
    await Device.findByIdAndUpdate(created.id, { $set: { shortId: 'DP-666', name: 'changed' } });
    assert.equal((await Device.findById(created.id)).shortId, 'DP-003');
    for (const value of ['dp-001', String(a._id).toUpperCase()]) {
      const result = await (await fetch(root + '/lookup/' + value)).json();
      assert.equal(result._id, String(a._id));
      assert.equal(result.shortId, 'DP-001');
      assert.equal(result.qrToken, undefined);
    }
    const label = (id, width, calibration) =>
      fetch(root + '/' + id + '/label', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ width, calibration }),
      });
    for (const width of [undefined, 50, 60]) {
      const result = await (await label(a._id, width)).json();
      assert.equal(result.width, width || 40);
      assert.equal(result.url, 'https://example.org/d/' + qrToken);
    }
    const settings = { scale: 85, offsetX: 1.2, offsetY: -0.4 };
    const adjusted = await (await label(a._id, 50, settings)).json();
    assert.deepEqual(adjusted.calibration, settings);
    assert.equal(adjusted.url, 'https://example.org/d/' + qrToken);
    assert.equal((await label(a._id, 40, { ...settings, scale: 110 })).status, 400);
    assert.equal((await label(a._id, 45)).status, 400);
    assert.deepEqual(await (await label(b._id, 40)).json(), { active: false });
    await Device.findByIdAndDelete(created._id);
    const batch = await Promise.all(Array.from({ length: 12 }, () => Device.create({ ...attrs })));
    assert.equal(new Set(batch.map((d) => d.shortId)).size, 12);
    assert.equal(batch.map((d) => d.shortId).sort()[0], 'DP-004');
    await CounterModel.updateOne({ _id: 'network-device-short-id' }, { $set: { seq: 999 } });
    assert.equal((await Device.create(attrs)).shortId, 'DP-1000');
    await assert.rejects(Device.collection.insertOne({ ...attrs, shortId: 'DP-001' }), { code: 11000 });
  },
);
