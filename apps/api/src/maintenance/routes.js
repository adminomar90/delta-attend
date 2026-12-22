import { Router } from 'express';
import { asyncHandler as run } from '../shared/errors.js';
import { requireCurrentAuth } from '../presentation/middlewares/authMiddleware.js';
import { ProjectModel as Project } from '../infrastructure/db/models/ProjectModel.js';
import { NetworkDeviceModel as Device } from '../infrastructure/db/models/NetworkDeviceModel.js';
import { UserModel as User } from '../infrastructure/db/models/UserModel.js';
import { Ticket } from './models.js';
import { ensure, field, mediaPath, saveMedia, reserveUpload, upload } from './intake.js';
import { states, priorities, finished } from '../../../../shared/maintenance.mjs';
import {
  access,
  workers,
  policy,
  updatePolicy,
  persist,
  log,
  alertStaff,
  deadline,
  validId,
} from './workflow.js';
import { populate, linkedOptions, applyLinks, snapshot, reportPdf } from './records.js';
import publicRoutes from './public.js';

const router = Router();
router.use((req, res, next) => {
  res.set({ 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
  next();
});
router.use('/public', publicRoutes);
router.use(
  requireCurrentAuth,
  run(async (req, res, next) => {
    req.rights = await access(req.user);
    next();
  }),
);
const projects = (filter) =>
  Project.find({ ...filter, archived: { $ne: true } })
    .select('name code')
    .sort('name')
    .lean();
const summary =
  'number status priority issue createdAt completedAt respondedAt dueAt cycleAt rating cost deviceType visit escalatedAt';
const denied = () => ensure(false, 'ليس لديك صلاحية لهذا الإجراء', 403);
const history = (scope, device) =>
  Ticket.find({ ...scope, device })
    .select('number status issue createdAt reports.at')
    .sort('-createdAt')
    .lean();

router.get(
  '/devices/:id',
  run(async (req, res) => {
    ensure(validId(req.params.id));
    const list = await history(req.rights.scope, req.params.id);
    if (!req.rights.admin) return res.json({ list });
    const device = await Device.findById(req.params.id).select('maintenanceProject warrantyUntil').lean();
    ensure(device, 'الجهاز غير موجود', 404);
    res.json({ device, list, projects: await projects({}) });
  }),
);
router.post(
  '/devices/:id',
  run(async (req, res) => {
    if (!req.rights.admin) denied();
    const { project, warranty } = req.body;
    ensure(
      validId(req.params.id) &&
        (!project || (validId(project) && (await Project.exists({ _id: project, archived: { $ne: true } })))),
    );
    ensure(
      !warranty ||
        (typeof warranty === 'string' &&
          /^\d{4}-\d\d-\d\d$/.test(warranty) &&
          Number.isFinite(Date.parse(warranty))),
    );
    const device = await Device.findByIdAndUpdate(req.params.id, {
      maintenanceProject: project || null,
      warrantyUntil: warranty || null,
    });
    ensure(device, 'الجهاز غير موجود', 404);
    const pending = { device: device._id, status: { $nin: ['CLOSED', 'CANCELLED'] } };
    for await (const t of Ticket.find(pending).cursor()) {
      const newlyLinked = Boolean(project && !t.project);
      if (newlyLinked) t.project = project;
      log(t, req.user, 'تحديث ربط الجهاز والضمان', { changes: { project: t.project, warranty } });
      await persist(t);
      if (newlyLinked) await alertStaff(t, 'تحديث بيانات جهاز الصيانة', req.user);
    }
    res.json({ ok: true });
  }),
);
router.post(
  '/policy',
  run(async (req, res) => {
    if (!req.rights.admin) denied();
    res.json({ hours: await updatePolicy(req.body.hours, req.user) });
  }),
);
router.get(
  '/',
  run(async (req, res) => {
    const tickets = await Ticket.find(req.rights.scope)
      .select(summary + ' requester device customer branch project assignees')
      .populate(populate.map((p) => ({ path: p.path, select: p.path === 'assignees' ? 'fullName' : 'name' })))
      .sort('-createdAt')
      .lean();
    res.json({ tickets, admin: req.rights.admin, hours: req.rights.admin ? await policy() : undefined });
  }),
);
router.use(
  '/:id',
  run(async (req, res, next) => {
    ensure(validId(req.params.id));
    req.ticket = await Ticket.findOne({ ...req.rights.scope, _id: req.params.id });
    ensure(req.ticket, 'الطلب غير موجود', 404);
    req.manager = req.rights.manages(req.ticket);
    next();
  }),
);
router.get(
  '/:id',
  run(async (req, res) => {
    const t = req.ticket;
    const list = await history(req.rights.scope, t.device);
    const options = await linkedOptions(t, req.user, req.manager);
    const people = req.manager
      ? await User.find({ active: true, role: { $in: workers } })
          .select('fullName role')
          .sort('fullName')
          .lean()
      : [];
    await t.populate([
      ...populate,
      { path: 'stock', select: 'material quantity', populate: { path: 'material', select: 'name unit' } },
      { path: 'task', select: 'ticketNumber status' },
    ]);
    const data = t.toObject();
    data.files = data.files.map(({ _id, mime, kind, size }) => ({ _id, mime, kind, size }));
    if (!options.expenses) delete data.expense;
    res.json({ ticket: data, list, manager: req.manager, engineer: req.rights.engineer, people, options });
  }),
);
router.get('/:id/files/:file', (req, res, next) => {
  const f = req.ticket.files.find((item) => item.id === req.params.file);
  if (!f) return res.sendStatus(404);
  res.set('Content-Security-Policy', "default-src 'none'; sandbox");
  const ext = f.mime === 'image/jpeg' ? 'jpg' : f.mime === 'video/mp4' ? 'mp4' : 'mov';
  res.download(mediaPath(f.key), req.ticket.number + '-' + f.id + '.' + ext, (err) => {
    if (err && !res.headersSent) res.sendStatus(404);
  });
});
router.get(
  '/:id/pdf/:report',
  run(async (req, res) => {
    const t = req.ticket;
    const report = t.reports.find((r) => r.id === req.params.report);
    ensure(report, 'التقرير غير موجود', 404);
    res.attachment(t.number + '.pdf').send(await reportPdf(t, report));
  }),
);

router.post(
  '/:id/media',
  reserveUpload,
  upload,
  run(async (req, res) => {
    const t = req.ticket;
    ensure(
      !['CLOSED', 'CANCELLED'].includes(t.status) &&
        req.files?.length &&
        ['before', 'after', 'work'].includes(req.body.kind),
    );
    log(t, req.user, 'إضافة مرفقات', { changes: { count: req.files.length, kind: req.body.kind } });
    await saveMedia(t, req.files, req.body.kind, () => persist(t));
    res.json({ ok: true });
  }),
);

router.post(
  '/:id',
  run(async (req, res) => {
    const t = req.ticket,
      b = req.body || {},
      actor = req.user;
    ensure(b.version === t.__v, 'الطلب تغير، أعد تحميل الصفحة', 409);
    ensure(!['CLOSED', 'CANCELLED'].includes(t.status), 'انتهت معالجة هذا الطلب', 409);
    const previous = t.status;
    const beforePriority = t.priority;
    const manager = req.manager;
    const staffStates = ['WORKING', 'CUSTOMER', 'PARTS'];
    if (req.rights.engineer) staffStates.push('RESOLVED', 'VISIT');
    if (
      !manager &&
      ['priority', 'assignees', 'stock', 'expense', 'task', 'cost', 'comment'].some((key) => key in b)
    )
      denied();
    if (!manager && !req.rights.engineer && 'visit' in b) denied();
    if (b.priority !== undefined) {
      ensure(typeof b.priority === 'string' && Object.hasOwn(priorities, b.priority));
      t.priority = b.priority;
    }
    if (b.assignees !== undefined) {
      ensure(Array.isArray(b.assignees) && b.assignees.length <= 20 && b.assignees.every(validId));
      const ids = [...new Set(b.assignees)];
      ensure(
        (await User.countDocuments({ _id: { $in: ids }, active: true, role: { $in: workers } })) ===
          ids.length,
      );
      if (String(ids) !== String(t.assignees)) {
        t.assignees = ids;
        if (!ids.length) t.status = 'REVIEW';
        else if (['NEW', 'REVIEW', 'REOPENED'].includes(t.status)) t.status = 'ASSIGNED';
      }
    }
    if (b.visit !== undefined) {
      if (previous === 'RESOLVED' && !manager) denied();
      ensure(!b.visit || (typeof b.visit === 'string' && Number.isFinite(Date.parse(b.visit))));
      t.visit = b.visit || null;
      if (t.visit && +t.visit > Date.now() && t.isModified('visit')) t.status = 'VISIT';
    }
    if (b.status && b.status !== previous) {
      ensure(
        typeof b.status === 'string' &&
          Object.hasOwn(states, b.status) &&
          !['NEW', 'REOPENED'].includes(b.status),
      );
      if (!manager && (!staffStates.includes(b.status) || previous === 'RESOLVED')) denied();
      t.status = b.status;
    }
    if (['ASSIGNED', 'WORKING', 'VISIT'].includes(t.status)) ensure(t.assignees.length, 'عيّن موظفاً أولاً');
    if (t.status === 'VISIT')
      ensure(
        t.visit && ((previous === 'VISIT' && !t.isModified('visit')) || +t.visit > Date.now()),
        'اختر موعد زيارة مستقبلياً',
      );
    for (const key of ['cause', 'solution', 'actions', 'otherParts'])
      if (key in b) t[key] = field(b[key], 1500);
    if ('cost' in b) {
      ensure(Number.isSafeInteger(b.cost) && b.cost >= 0 && b.cost <= 1e12, 'كلفة غير صالحة');
      t.cost = b.cost;
    }
    if (['expense', 'task', 'stock'].some((key) => key in b))
      applyLinks(t, b, await linkedOptions(t, actor, manager));
    const note = field(b.note, 2000),
      comment = field(b.comment, 1000);
    if (t.status === 'CANCELLED') ensure(note, 'سجل سبب الإلغاء في الملاحظات الداخلية');
    if (t.status === 'CLOSED') {
      ensure(t.cause && t.solution && t.actions, 'سجل سبب العطل والحل والإجراءات قبل الإغلاق');
      await snapshot(t, actor);
    }
    const changed = t.directModifiedPaths().filter((k) => !k.includes('.') && k !== 'reports');
    ensure(changed.length || note || comment, 'لم تُجر أي تغييرات');
    const changes = Object.fromEntries(
      changed.map((k) => {
        const value = t.get(k);
        if (k === 'stock') return [k, value.map((item) => String(item._id || item))];
        return [k, value?._id || value || (value === 0 ? 0 : null)];
      }),
    );
    if (changes.assignees)
      changes.assignees = (await User.find({ _id: { $in: t.assignees } }).select('fullName')).map(
        (a) => a.fullName,
      );
    if (!t.respondedAt && (t.status !== 'NEW' || comment)) {
      t.respondedAt = new Date();
      t.escalatedAt = undefined;
    }
    if (['CLOSED', 'CANCELLED'].includes(t.status)) t.dedup = undefined;
    if (['CLOSED', 'RESOLVED'].includes(t.status)) t.completedAt ||= new Date();
    else t.completedAt = undefined;
    if (t.priority !== beforePriority) t.escalatedAt = undefined;
    deadline(t, await policy());
    const action =
      previous !== t.status
        ? states[previous] + ' ← ' + states[t.status]
        : changes.assignees
          ? 'تحديث الفريق'
          : 'تحديث الطلب';
    log(t, actor, action, { changes, note, comment });
    await persist(t);
    if (previous !== t.status || changes.assignees || changes.visit) await alertStaff(t, action, actor);
    res.json({ ok: true });
  }),
);
export default router;
