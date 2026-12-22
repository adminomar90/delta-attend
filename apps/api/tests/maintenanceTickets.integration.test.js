import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { unlink } from 'node:fs/promises';
import mongoose from 'mongoose';
import express from 'express';
import sharp from 'sharp';

test(
  'QR maintenance lifecycle with isolated local MongoDB',
  { skip: process.env.TEST_MAINTENANCE_DB !== '1' },
  async (ctx) => {
    const db = 'dp_test_mnt_' + randomBytes(12).toString('hex');
    process.env.MONGO_URI = 'mongodb://127.0.0.1:27017/' + db;
    process.env.JWT_SECRET = randomBytes(32).toString('hex');
    process.env.VAPID_PUBLIC_KEY = '';
    process.env.VAPID_PRIVATE_KEY = '';
    const { default: routes } = await import('../src/maintenance/routes.js');
    const { authTokenService } = await import('../src/application/services/authTokenService.js');
    const { errorHandler } = await import('../src/presentation/middlewares/errorHandler.js');
    const { escalate } = await import('../src/maintenance/workflow.js');
    const { mediaPath } = await import('../src/maintenance/intake.js');
    const { Ticket } = await import('../src/maintenance/models.js');
    mongoose.set('strictQuery', true);
    await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 3000 });
    const app = express();
    app.use(express.json(), routes, errorHandler);
    const server = app.listen(0, '127.0.0.1');
    ctx.after(async () => {
      server.close();
      assert.equal(mongoose.connection.name, db);
      for (const t of await Ticket.find()) for (const f of t.files) await unlink(mediaPath(f.key));
      await mongoose.connection.dropDatabase();
      await mongoose.disconnect();
    });
    await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
    const {
      User,
      Project,
      NetworkDevice,
      NetworkCustomer,
      NetworkBranch,
      Notification,
      Task,
      StockTransaction,
      Material,
      FinancialDisbursement,
    } = mongoose.models;
    const [gm, pm, eng, tech, outsider] = await User.create(
      ['GENERAL_MANAGER', 'PROJECT_MANAGER', 'TECHNICAL_STAFF', 'SERVICE_STAFF', 'TEAM_LEAD'].map((role) => ({
        fullName: role,
        role,
        email: role + '@example.invalid',
        passwordHash: randomBytes(32).toString('hex'),
      })),
    );
    const project = new mongoose.Types.ObjectId();
    await Project.collection.insertOne({
      _id: project,
      owner: gm._id,
      projectManager: pm._id,
      name: 'isolated',
      code: 'TEST',
    });
    const ref = async (model, attrs) =>
      (await model.collection.insertOne({ project, ...attrs })).insertedId.toString();
    const task = await ref(Task, { title: 'work', ticketNumber: 'T-1' });
    const expense = await ref(FinancialDisbursement, { requestNo: 'C-1', amount: 4000 });
    const material = await ref(Material, { name: 'wire' });
    const stock = await ref(StockTransaction, {
      material: new mongoose.Types.ObjectId(material),
      transactionType: 'OUT',
      quantity: 3,
    });
    const customer = await NetworkCustomer.create({ name: 'client', createdBy: gm });
    const branch = await NetworkBranch.create({ customer, name: 'site', createdBy: gm });
    const token = randomBytes(24).toString('base64url');
    const device = await NetworkDevice.create({
      name: 'camera',
      deviceType: 'CAMERA',
      customer,
      branch,
      createdBy: gm,
      qrToken: token,
      managementIp: '192.0.2.1',
    });
    const call = async (path, user, body, status = 200) => {
      const headers = {};
      if (user) headers.Authorization = 'Bearer ' + authTokenService.sign({ sub: user.id });
      const form = body instanceof FormData;
      if (!form) headers['Content-Type'] = 'application/json';
      const response = await fetch('http://127.0.0.1:' + server.address().port + path, {
        headers,
        method: body ? 'POST' : 'GET',
        body: !body ? undefined : form ? body : JSON.stringify(body),
      });
      const result = response.headers.get('content-type')?.includes('json')
        ? await response.json()
        : Buffer.from(await response.arrayBuffer());
      assert.equal(response.status, status, path + ' ' + (result.message || ''));
      return result;
    };
    await call('/', null, null, 401);
    await call('/devices/' + device.id, gm, { project: project.toString(), warranty: '2030-02-20' });
    await call('/public/options', null, { token: 'x'.repeat(32) }, 404);
    const photo = await sharp({ create: { width: 48, height: 48, channels: 3, background: 'red' } })
      .png()
      .toBuffer();
    async function form(invalid = false) {
      const opt = await call('/public/options', null, { token });
      assert.ok(opt.options.includes('لا توجد صورة'));
      const data = new FormData();
      for (const [k, v] of Object.entries({
        token,
        id: opt.id,
        answer: opt.question
          .split(' + ')
          .map(Number)
          .reduce((a, b) => a + b),
        issue: opt.options[0],
        phone: '٠٧٧٠١٢٣٤٥٦٧',
        requester: 'زبون',
        description: 'الصورة متوقفة',
        device: gm.id,
        status: 'CLOSED',
      }))
        data.set(k, v);
      data.set('media', new Blob([invalid ? 'invalid' : photo], { type: 'image/png' }), 'camera.png');
      return data;
    }
    await call('/public/create', null, await form(true), 400);
    const invalidVideo = await form();
    invalidVideo.set('media', new Blob(['broken'], { type: 'video/mp4' }), 'invalid.mp4');
    await call('/public/create', null, invalidVideo, 400);
    const { track, number } = await call('/public/create', null, await form(), 201);
    assert.match(number, /^DP-MNT-\d{4}-\d{4}$/);
    await call('/public/create', null, await form(), 409);
    await call('/public/track', null, { track: 'x'.repeat(43) }, 404);
    const list = await call('/', gm);
    const path = '/' + list.tickets[0]._id;
    const detail = async (user = gm) => (await call(path, user)).ticket;
    const update = async (user, b, status) =>
      call(path, user, { version: (await detail(user)).__v, ...b }, status);
    const t = await detail(pm);
    assert.equal(t.status, 'NEW');
    assert.equal(t.device._id, device.id);
    assert.equal(t.project._id, project.toString());
    assert.equal(t.device.managementIp, undefined);
    assert.equal(t.tracking, undefined);
    await call(path, outsider, null, 404);
    await call(path, tech, null, 404);
    await call('/policy', pm, { hours: list.hours }, 403);
    await call('/policy', gm, { hours: { ...list.hours, MEDIUM: [1, 4] } });
    const late = new Date(Date.now() + 7200000);
    await Promise.all([escalate(late), escalate(late)]);
    assert.equal((await detail()).events.filter((e) => e.action.includes('تصعيد')).length, 1);
    await call(path, pm, { version: 0, status: 'WORKING' }, 409);
    await update(pm, { status: 'REVIEW', note: 'secret note', comment: 'نتابع الطلب' });
    await update(gm, { task: outsider.id }, 400);
    await update(gm, { assignees: [eng.id, tech.id], priority: 'HIGH', task, expense, stock: [stock] });
    assert.equal((await detail(tech)).status, 'ASSIGNED');
    await update(tech, { status: 'CLOSED' }, 403);
    await update(tech, { cost: 30 }, 403);
    await update(eng, { status: 'VISIT', visit: new Date(Date.now() + 86400000).toISOString() });
    for (const status of ['WORKING', 'CUSTOMER', 'PARTS']) await update(tech, { status });
    for (const kind of ['before', 'after']) {
      const data = new FormData();
      data.set('kind', kind);
      data.set('media', new Blob([photo], { type: 'image/png' }), 'image.png');
      await call(path + '/media', tech, data);
    }
    const file = path + '/files/' + t.files[0]._id;
    await call(file, outsider, null, 404);
    assert.equal((await call(file, eng))[0], 255);
    await update(gm, { status: 'CLOSED' }, 400);
    await update(eng, {
      status: 'RESOLVED',
      cause: 'انقطاع الطاقة',
      actions: 'الفحص والتبديل',
      solution: 'استبدال المحول',
    });
    await update(pm, { status: 'CLOSED', cost: 4000 });
    const closed = await detail();
    assert.equal(closed.reports.length, 1);
    assert.ok(closed.reports[0].parts[0].includes('wire'));
    assert.equal((await call(path + '/pdf/' + closed.reports[0]._id, gm)).subarray(0, 5).toString(), '%PDF-');
    assert.equal((await call('/devices/' + device.id, gm)).list[0].reports.length, 1);
    const view = await call('/public/track', null, { track });
    assert.equal(view.comments[0].text, 'نتابع الطلب');
    assert.equal(view.status, 'CLOSED');
    assert.doesNotMatch(
      JSON.stringify(view),
      /secret note|192.0.2.1|tracking|phone|requester|files|assignees/,
    );
    await call('/public/track', null, { track, action: 'rate', rating: 5, message: 'شكراً' });
    await call('/public/track', null, { track, action: 'rate', rating: 5 }, 400);
    await call('/public/track', null, { track, action: 'reopen', message: 'عاد العطل' });
    const reopened = await detail();
    assert.equal(reopened.status, 'REOPENED');
    assert.equal(reopened.rating, 5);
    assert.equal(reopened.reports.length, 1);
    await update(pm, { status: 'CLOSED' }, 400);
    await update(pm, { status: 'CANCELLED', note: 'بناءً على الطلب' });
    const duplicateRace = await Promise.all([form(), form()]);
    const created = await Promise.all(
      duplicateRace.map((body) =>
        fetch('http://127.0.0.1:' + server.address().port + '/public/create', { method: 'POST', body }),
      ),
    );
    assert.deepEqual(created.map((r) => r.status).sort(), [201, 409]);
    const next = await created.find((r) => r.status === 201).json();
    assert.notEqual(next.number, number);
    await NetworkDevice.updateOne({ _id: device._id }, { qrToken: null });
    await call('/public/options', null, { token }, 404);
    assert.ok(await Notification.exists({ user: eng._id, 'metadata.maintenanceTicket': t._id }));
  },
);
