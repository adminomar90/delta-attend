import { TaskModel } from '../infrastructure/db/models/TaskModel.js';
import { FinancialDisbursementModel } from '../infrastructure/db/models/FinancialDisbursementModel.js';
import { StockTransactionModel } from '../infrastructure/db/models/StockTransactionModel.js';
import '../infrastructure/db/models/MaterialModel.js';
import '../infrastructure/db/models/NetworkBranchModel.js';
import '../infrastructure/db/models/NetworkCustomerModel.js';
import { Permission } from '../shared/constants.js';
import { hasPermission } from '../shared/permissions.js';
import {
  createDoc,
  drawHeader,
  drawTableRow,
  drawTextBlock,
  finalize,
} from '../infrastructure/reports/pdfTemplate.js';
import { ensure } from './intake.js';
import { validId } from './workflow.js';

export const populate = [
  { path: 'customer', select: 'name' },
  { path: 'branch', select: 'name city address' },
  { path: 'device', select: 'name model physicalLocation warrantyUntil installedAt' },
  { path: 'project', select: 'name code' },
  { path: 'assignees', select: 'fullName' },
];
const stockFields = 'material quantity performedAt warehouse';
const material = { path: 'material', select: 'name unit' };
export const partText = (part) =>
  [part.material?.name || 'قطعة', part.quantity, part.material?.unit].join(' ');

export async function linkedOptions(t, user, manager) {
  if (!t.project || !manager) return {};
  const filter = { project: t.project._id };
  const options = {};
  if (hasPermission(user, Permission.VIEW_ALL_TASKS)) {
    options.tasks = await TaskModel.find({ ...filter, archived: { $ne: true } })
      .select('title ticketNumber status')
      .sort('-createdAt')
      .lean();
  }
  if (hasPermission(user, Permission.VIEW_MATERIAL_REPORTS)) {
    options.stock = await StockTransactionModel.find({ ...filter, transactionType: 'OUT' })
      .select(stockFields)
      .populate(material)
      .sort('-performedAt')
      .lean();
  }
  if (hasPermission(user, Permission.VIEW_ALL_FINANCIAL_DISBURSEMENTS)) {
    options.expenses = await FinancialDisbursementModel.find({ ...filter, archived: { $ne: true } })
      .select('requestNo status approvedAmount amount currency')
      .sort('-createdAt')
      .lean();
  }
  return options;
}
export function applyLinks(t, data, options) {
  for (const [key, source] of [
    ['expense', 'expenses'],
    ['task', 'tasks'],
    ['stock', 'stock'],
  ]) {
    if (!(key in data)) continue;
    const ids = key === 'stock' ? data[key] : data[key] ? [data[key]] : [];
    ensure(
      options[source] &&
        Array.isArray(ids) &&
        ids.length <= 50 &&
        ids.every((id) => validId(id) && options[source].some((item) => item._id.equals(id))),
      'المرجع غير متاح لهذا المشروع',
    );
    t[key] = key === 'stock' ? [...new Set(ids)] : ids[0] || null;
  }
}
export async function snapshot(t, actor) {
  const record = await t.populate([...populate, { path: 'stock', select: stockFields, populate: material }]);
  const { customer, branch, device, project, stock, assignees } = record;
  t.reports.push({
    number: t.reports.length + 1,
    at: new Date(),
    by: actor.fullName,
    cause: t.cause,
    solution: t.solution,
    actions: t.actions,
    cost: t.cost,
    parts: [...stock.map(partText), t.otherParts].filter(Boolean),
    staff: assignees.map((a) => a.fullName),
    visit: t.visit,
    customer: customer?.name,
    location: [branch?.city, branch?.name, branch?.address, device?.physicalLocation]
      .filter(Boolean)
      .join(' • '),
    device: device?.name,
    project: project?.name,
    warranty: device?.warrantyUntil,
  });
}
export async function reportPdf(t, r) {
  const ctx = createDoc({ title: t.number });
  drawHeader(ctx, {
    title: 'تقرير صيانة جهاز',
    subtitle: r.device || t.deviceType,
    reportId: t.number,
    date: r.at,
  });
  const rows = [
    ['العميل', r.customer],
    ['المشروع', r.project],
    ['الموقع', r.location],
    ['نهاية الضمان', r.warranty?.toISOString().slice(0, 10)],
    ['المشكلة', t.issue],
    ['الفريق', r.staff.join('، ')],
    ['اعتماد الإغلاق', r.by],
    ['تاريخ الزيارة', r.visit?.toLocaleString('ar-IQ', { timeZone: 'Asia/Baghdad' })],
    ['الكلفة بالدينار العراقي', String(r.cost)],
  ];
  rows.forEach(([label, value], i) => drawTableRow(ctx, label, value || '—', i));
  for (const [key, text] of [
    ['سبب العطل', r.cause],
    ['الحل', r.solution],
    ['الإجراءات المتخذة', r.actions],
    ['قطع الغيار', r.parts.join('، ') || '—'],
  ])
    drawTextBlock(ctx, key, text);
  return finalize(ctx, { footerLabel: 'تقرير صيانة • ' + t.number });
}
