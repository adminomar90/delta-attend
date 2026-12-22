import mongoose from 'mongoose';
import { states, priorities } from '../../../../shared/maintenance.mjs';

const { Schema, model } = mongoose;
const ref = (modelName, required = false) => ({ type: Schema.Types.ObjectId, ref: modelName, required });
const file = new Schema({
  kind: { type: String, enum: ['customer', 'before', 'after', 'work'] },
  mime: String,
  size: Number,
  key: String,
});
const event = new Schema({
  actor: ref('User'),
  name: String,
  at: { type: Date, default: Date.now },
  action: String,
  status: String,
  note: String,
  comment: String,
  changes: Schema.Types.Mixed,
});
const report = new Schema({
  at: Date,
  by: String,
  cause: String,
  solution: String,
  actions: String,
  cost: Number,
  parts: [String],
  staff: [String],
  visit: Date,
  number: Number,
  customer: String,
  location: String,
  device: String,
  project: String,
  warranty: Date,
});
const schema = new Schema(
  {
    number: { type: String, required: true, unique: true },
    tracking: { type: String, unique: true, required: true, select: false },
    dedup: String,
    device: ref('NetworkDevice', true),
    customer: ref('NetworkCustomer', true),
    branch: ref('NetworkBranch', true),
    project: ref('Project'),
    deviceType: String,
    requester: String,
    phone: String,
    issue: String,
    description: String,
    contactTime: String,
    status: { type: String, enum: Object.keys(states), default: 'NEW' },
    priority: { type: String, enum: Object.keys(priorities), default: 'MEDIUM' },
    assignees: [ref('User')],
    visit: Date,
    task: ref('Task'),
    expense: ref('FinancialDisbursement'),
    stock: [ref('StockTransaction')],
    cost: { type: Number, min: 0, default: 0 },
    cause: String,
    solution: String,
    actions: String,
    otherParts: String,
    files: [file],
    events: [event],
    reports: [report],
    rating: { type: Number, min: 1, max: 5 },
    feedback: String,
    respondedAt: Date,
    completedAt: Date,
    cycleAt: Date,
    dueAt: Date,
    escalatedAt: Date,
  },
  { timestamps: true, optimisticConcurrency: true },
);
schema.index({ dedup: 1 }, { unique: true, partialFilterExpression: { dedup: { $type: 'string' } } });
schema.index({ device: 1, createdAt: -1 });
schema.index({ assignees: 1, createdAt: -1 });
schema.index({ dueAt: 1, escalatedAt: 1 });
schema.index({ project: 1, status: 1 });
export const Ticket = model('MaintenanceTicket', schema);
export const Policy = model(
  'MaintenanceSla',
  new Schema(
    {
      _id: String,
      hours: { type: Map, of: [Number] },
      updatedBy: ref('User'),
    },
    { timestamps: true },
  ),
);
export const Limit = model(
  'MaintenanceLimit',
  new Schema({
    _id: String,
    count: Number,
    expires: { type: Date, expires: 0 },
    answer: String,
  }),
);
