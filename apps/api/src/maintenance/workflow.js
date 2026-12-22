import { Ticket, Policy } from './models.js';
import { ProjectModel as Project } from '../infrastructure/db/models/ProjectModel.js';
import { UserModel as User } from '../infrastructure/db/models/UserModel.js';
import { notificationService } from '../application/services/notificationService.js';
import { hasPermission } from '../shared/permissions.js';
import { Permission } from '../shared/constants.js';
import { ensure, hash } from './intake.js';
import { states, finished, priorities } from '../../../../shared/maintenance.mjs';

export const defaults = { LOW: [24, 168], MEDIUM: [8, 72], HIGH: [4, 24], CRITICAL: [1, 8] };
export const policy = async () => (await Policy.findById('default').lean())?.hours || defaults;
export const supervisors = ['PROJECT_MANAGER', 'ASSISTANT_PROJECT_MANAGER', 'TEAM_LEAD'];
export const workers = [...supervisors, 'TECHNICAL_STAFF', 'SERVICE_STAFF', 'GENERAL_MANAGER'];
export const validId = (id) => typeof id === 'string' && /^[a-f\d]{24}$/i.test(id);
export const duplicateKey = (t) => hash([t.device, t.phone, t.issue].join('|'));
export function deadline(t, hours) {
  const [response, completion] = hours[t.priority];
  t.dueAt = new Date(+t.cycleAt + 3600000 * (t.respondedAt ? completion : response));
}
export function log(t, actor, action, details = {}) {
  t.events.push({
    actor: actor?.id,
    name: actor?.fullName || 'النظام',
    action,
    status: t.status,
    ...details,
  });
}
export async function persist(t) {
  try {
    await t.save();
  } catch (err) {
    if (err.code === 11000) ensure(false, 'يوجد طلب نشط بنفس البيانات. استخدم رابط المتابعة.', 409);
    if (err.name === 'VersionError') ensure(false, 'تم تحديث الطلب. أعد تحميل الصفحة.', 409);
    throw err;
  }
}
export async function access(user) {
  ensure(hasPermission(user, Permission.REGISTER_MAINTENANCE_VISITS), 'غير مصرح', 403);
  const admin = user.role === 'GENERAL_MANAGER';
  const supervisor = admin || supervisors.includes(user.role);
  const managed = admin
    ? {}
    : {
        $or: [
          { owner: user.id },
          { projectManager: user.id },
          { projectSupervisors: { $elemMatch: { employee: user.id, active: true } } },
          { 'projectDepartments.manager': user.id },
        ],
      };
  const projectIds = supervisor && !admin ? await Project.distinct('_id', managed) : [];
  const scope = admin ? {} : { $or: [{ assignees: user.id }, { project: { $in: projectIds } }] };
  return {
    admin,
    supervisor,
    managed,
    scope,
    engineer: user.role === 'TECHNICAL_STAFF',
    manages: (t) => admin || projectIds.some((id) => id.equals(t.project?._id || t.project)),
  };
}
export async function notify(t, title, actor) {
  const ids = [...t.assignees.map((a) => a._id || a)];
  if (t.project) {
    const project = await Project.findById(t.project._id || t.project)
      .select('projectManager owner projectSupervisors projectDepartments')
      .lean();
    const team = [
      project?.owner,
      project?.projectManager,
      ...(project?.projectSupervisors || []).filter((s) => s.active).map((s) => s.employee),
      ...(project?.projectDepartments || []).map((d) => d.manager),
    ].filter(Boolean);
    ids.push(
      ...(await User.distinct('_id', { _id: { $in: team }, active: true, role: { $in: supervisors } })),
    );
  }
  ids.push(...(await User.distinct('_id', { active: true, role: 'GENERAL_MANAGER' })));
  await notificationService.notifyUsers(ids, {
    type: 'SYSTEM',
    titleAr: title,
    messageAr: t.number + ' • ' + states[t.status],
    createdBy: actor?.id,
    metadata: { maintenanceTicket: String(t._id) },
  });
}
export const alertStaff = (...args) =>
  notify(...args).catch((err) => console.error('Maintenance notification:', err.message));

export async function escalate(now = new Date()) {
  const due = { dueAt: { $lte: now }, escalatedAt: null, status: { $nin: finished } };
  for (const { _id } of await Ticket.find(due).select('_id').limit(100).lean()) {
    const ticket = await Ticket.findOneAndUpdate(
      { ...due, _id },
      {
        $set: { escalatedAt: now },
        $inc: { __v: 1 },
        $push: { events: { action: 'تصعيد تلقائي لتجاوز المهلة', name: 'النظام', at: now } },
      },
      { new: true },
    );
    if (!ticket) continue;
    try {
      await notify(ticket, ticket.respondedAt ? 'تأخر إنجاز الصيانة' : 'تأخر الرد على طلب صيانة');
    } catch (error) {
      await Ticket.updateOne({ _id, escalatedAt: now }, { $unset: { escalatedAt: 1 } });
      throw error;
    }
  }
}
export function startMaintenanceScheduler() {
  const run = () => escalate().catch((error) => console.error('Maintenance SLA:', error.message));
  run();
  setInterval(run, 60000).unref();
}
export async function updatePolicy(input, actor) {
  const hours = {};
  for (const key of Object.keys(priorities)) {
    const pair = input?.[key];
    ensure(
      Array.isArray(pair) &&
        pair.length === 2 &&
        pair.every((n) => Number.isInteger(n) && n > 0 && n <= 8760) &&
        pair[0] <= pair[1],
      'يجب أن تكون مهلة الإنجاز أكبر من أو تساوي مهلة الرد',
    );
    hours[key] = pair;
  }
  await Policy.findByIdAndUpdate('default', { hours, updatedBy: actor.id }, { upsert: true });
  for await (const t of Ticket.find({ status: { $nin: finished } }).cursor()) {
    const before = +t.dueAt;
    deadline(t, hours);
    if (before !== +t.dueAt) {
      t.escalatedAt = undefined;
      log(t, actor, 'تغيير مهلة الخدمة', { changes: { dueAt: t.dueAt } });
      await persist(t);
    }
  }
  return hours;
}
