import { Router } from 'express';
import { asyncHandler as run } from '../shared/errors.js';
import { CounterModel } from '../infrastructure/db/models/CounterModel.js';
import { Ticket } from './models.js';
import {
  ensure,
  hash,
  secret,
  field,
  phoneNumber,
  throttle,
  quota,
  identify,
  challenge,
  verifyAnswer,
  saveMedia,
  reserveUpload,
  upload,
} from './intake.js';
import { duplicateKey, deadline, policy, persist, log, alertStaff } from './workflow.js';

const router = Router();
router.use((req, res, next) => {
  if (!req.is('application/json') && !req.is('multipart/form-data')) return res.sendStatus(415);
  next();
});
router.post(
  '/options',
  throttle('options', 60),
  run(async (req, res) => {
    const { options } = await identify(req.body?.token);
    res.json({ options, ...(await challenge(req.body.token)) });
  }),
);

router.post(
  '/create',
  throttle('create', 12),
  reserveUpload,
  upload,
  run(async (req, res) => {
    const b = req.body;
    const { device, options } = await identify(b.token);
    await verifyAnswer(b);
    ensure(options.includes(b.issue), 'اختر نوع المشكلة');
    const phone = phoneNumber(b.phone);
    await quota('device:' + device._id, 15, 60);
    await quota('phone:' + phone, 8, 60);
    const track = secret();
    const t = new Ticket({
      device: device._id,
      customer: device.customer,
      branch: device.branch,
      project: device.maintenanceProject,
      deviceType: device.deviceType,
      cycleAt: new Date(),
      tracking: hash(track),
      requester: field(b.requester, 100, 2),
      phone,
      issue: b.issue,
      description: field(b.description, 2000, 5),
      contactTime: field(b.contactTime, 100),
    });
    t.dedup = duplicateKey(t);
    ensure(
      !(await Ticket.exists({ dedup: t.dedup })),
      'يوجد طلب نشط بنفس البيانات. استخدم رابط المتابعة.',
      409,
    );
    deadline(t, await policy());
    const year = new Date(Date.now() + 10800000).getUTCFullYear();
    const counter = await CounterModel.findByIdAndUpdate(
      'DP-MNT-' + year,
      { $inc: { seq: 1 } },
      { upsert: true, new: true },
    );
    t.number = counter._id + '-' + String(counter.seq).padStart(4, '0');
    log(t, { fullName: 'الزبون' }, 'تقديم الطلب');
    await saveMedia(t, req.files || [], 'customer', () => persist(t));
    await alertStaff(t, 'طلب صيانة جديد');
    res.status(201).json({ number: t.number, track });
  }),
);

function publicView(t) {
  return {
    number: t.number,
    status: t.status,
    issue: t.issue,
    createdAt: t.createdAt,
    visit: t.visit,
    completedAt: t.completedAt,
    rating: t.rating,
    comments: t.events.filter((e) => e.comment).map((e) => ({ at: e.at, text: e.comment })),
  };
}
router.post(
  '/track',
  throttle('track', 80),
  run(async (req, res) => {
    const { track, action, rating, message } = req.body || {};
    ensure(typeof track === 'string' && /^[\w-]{43}$/.test(track), 'رابط المتابعة غير صالح', 404);
    const t = await Ticket.findOne({ tracking: hash(track) });
    ensure(t, 'رابط المتابعة غير صالح', 404);
    if (action) {
      await quota('feedback:' + t._id, 8, 60);
      ensure(['RESOLVED', 'CLOSED'].includes(t.status), 'هذا الطلب غير مكتمل', 409);
      const customer = { fullName: 'الزبون' };
      if (action === 'rate') {
        ensure(!t.rating && Number.isInteger(rating) && rating >= 1 && rating <= 5, 'تحقق من التقييم');
        t.rating = rating;
        t.feedback = field(message, 1000);
        log(t, customer, 'تقييم الخدمة', { changes: { rating, feedback: t.feedback } });
      } else {
        ensure(action === 'reopen');
        const reason = field(message, 1000, 3);
        t.status = 'REOPENED';
        t.cycleAt = new Date();
        t.dedup = duplicateKey(t);
        for (const key of [
          'visit',
          'respondedAt',
          'completedAt',
          'escalatedAt',
          'cause',
          'solution',
          'actions',
        ])
          t[key] = undefined;
        deadline(t, await policy());
        log(t, customer, 'طلب إعادة فتح', { note: reason });
      }
      await persist(t);
      await alertStaff(t, action === 'rate' ? 'تقييم خدمة الصيانة' : 'إعادة فتح طلب الصيانة');
    }
    res.json(publicView(t));
  }),
);
export default router;
