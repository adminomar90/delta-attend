import mongoose from 'mongoose';
import { CounterModel } from './CounterModel.js';
import {
  DeviceStatus,
  DeviceType,
} from '../../../application/services/networkDocsService.js';

const networkDeviceSchema = new mongoose.Schema(
  {
    shortId: { type: String, immutable: true, match: /^DP-\d{3,}$/ },
    // Missing until first print. Null means explicitly revoked.
    qrToken: { type: String, select: false },
    customer: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'NetworkCustomer',
      required: true,
      index: true,
    },
    branch: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'NetworkBranch',
      required: true,
      index: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    deviceType: {
      type: String,
      enum: Object.values(DeviceType),
      required: true,
      index: true,
    },
    vendor: {
      type: String,
      default: '',
      trim: true,
    },
    model: {
      type: String,
      default: '',
      trim: true,
    },
    serialNumber: {
      type: String,
      default: '',
      trim: true,
      uppercase: true,
    },
    macAddress: {
      type: String,
      default: '',
      trim: true,
      uppercase: true,
    },
    managementIp: {
      type: String,
      default: '',
      trim: true,
    },
    username: { type: String, default: '', trim: true },
    extensionNumber: { type: String, default: '', trim: true },
    cameraNumber: { type: String, default: '', trim: true },
    switchNumber: { type: String, default: '', trim: true },
    switchPort: { type: String, default: '', trim: true },
    portNumber: { type: String, default: '', trim: true },
    patchPanelPort: { type: String, default: '', trim: true },
    patchPanelNumber: { type: String, default: '', trim: true },
    connectedDeviceType: { type: String, default: '', trim: true },
    vlanNumber: { type: String, default: '', trim: true },
    portCount: { type: Number, default: null, min: 1, validate: { validator: (value) => value == null || Number.isSafeInteger(value), message: 'عدد المنافذ يجب أن يكون عدداً صحيحاً موجباً' } },
    secret: { type: mongoose.Schema.Types.ObjectId, ref: 'NetworkSecret', default: null },
    physicalLocation: {
      type: String,
      default: '',
      trim: true,
    },
    rackName: {
      type: String,
      default: '',
      trim: true,
    },
    rackPosition: {
      type: String,
      default: '',
      trim: true,
    },
    firmwareVersion: {
      type: String,
      default: '',
      trim: true,
    },
    maintenanceProject: { type: mongoose.Schema.Types.ObjectId, ref: 'Project', default: null },
    warrantyUntil: { type: Date, default: null },
    installedAt: {
      type: Date,
      default: null,
    },
    status: {
      type: String,
      enum: Object.values(DeviceStatus),
      default: DeviceStatus.ACTIVE,
      index: true,
    },
    notes: {
      type: String,
      default: '',
      trim: true,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
  },
  {
    timestamps: true,
  },
);

networkDeviceSchema.index(
  { branch: 1, managementIp: 1 },
  {
    unique: true,
    partialFilterExpression: {
      managementIp: { $type: 'string', $gt: '' },
    },
  },
);

networkDeviceSchema.index(
  { branch: 1, serialNumber: 1 },
  {
    unique: true,
    partialFilterExpression: {
      serialNumber: { $type: 'string', $gt: '' },
    },
  },
);

networkDeviceSchema.index({ qrToken: 1 }, {
  unique: true, partialFilterExpression: { qrToken: { $type: 'string' } },
});

// This counter is global for the lifetime of the database. Deletion never decrements it.
async function nextShortId() {
  const counter = await CounterModel.findByIdAndUpdate('network-device-short-id',
    { $inc: { seq: 1 } }, { new: true, upsert: true });
  return 'DP-' + String(counter.seq).padStart(3, '0');
}

networkDeviceSchema.index({ shortId: 1 }, {
  unique: true, partialFilterExpression: { shortId: { $type: 'string' } },
});

networkDeviceSchema.pre('validate', async function assignShortId() {
  if (!this.isNew) return;
  this.$locals.shortId ??= await nextShortId();
  this.shortId = this.$locals.shortId;
});

// The sole write to an existing immutable field is a guarded, one-time migration.
// Use the native collection so timestamps and QR tokens remain untouched.
networkDeviceSchema.statics.backfillShortIds = async function () {
  await this.init();
  const missing = { shortId: null };
  const cursor = this.find(missing).select('_id').sort({ createdAt: 1, _id: 1 }).lean().cursor();
  for await (const { _id } of cursor) {
    await this.collection.updateOne({ _id, ...missing }, { $set: { shortId: await nextShortId() } });
  }
};

export const NetworkDeviceModel = mongoose.model('NetworkDevice', networkDeviceSchema);
