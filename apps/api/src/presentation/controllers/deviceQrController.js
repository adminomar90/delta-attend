import { randomBytes } from 'node:crypto';
import { env } from '../../config/env.js';
import { NetworkDeviceModel as Device } from '../../infrastructure/db/models/NetworkDeviceModel.js';
import { labelGeometry, labelWidths } from '../../../../../shared/deviceLabels.mjs';
import { renderDeviceLabel } from '../../infrastructure/reports/deviceLabel.js';
import { AppError, asyncHandler } from '../../shared/errors.js';

const newToken = () => randomBytes(24).toString('base64url');
const noCache = (res) => res.set('Cache-Control', 'private, no-store');
const missing = () => new AppError('الجهاز غير موجود', 404);

function labelOrigin() {
  const configured = process.env.DEVICE_QR_ORIGIN || env.frontendOrigin.find(url => url.startsWith('https://')) || env.frontendOrigin[0];
  const site = new URL(configured);
  if (site.protocol !== 'https:' && !(process.env.NODE_ENV !== 'production' &&
      site.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(site.hostname))) {
    throw new AppError('يجب ضبط عنوان HTTPS لتطبيق دلتا بلص.', 503);
  }
  return site.origin;
}

async function lookup(token, projection) {
  if (typeof token !== 'string' || !/^[\w-]{32}$/.test(token)) return null;
  return Device.findOne({ qrToken: token }).select(projection).lean();
}

export const verifyDeviceQr = asyncHandler(async (req, res) => {
  noCache(res).json({ active: Boolean(await lookup(req.body?.token, '_id')) });
});

export const resolveDeviceQr = asyncHandler(async (req, res) => {
  noCache(res);
  const device = await lookup(req.body?.token, 'customer branch');
  if (!device) throw new AppError('الرمز غير صالح', 404);
  res.json({ customer: device.customer, branch: device.branch, device: device._id });
});

export const findDeviceByIdentifier = asyncHandler(async (req, res) => {
  const id = String(req.params.identifier).trim().toUpperCase();
  const filter = /^DP-\d{3,}$/.test(id) ? { shortId: id } : /^[A-F0-9]{24}$/.test(id) ? { _id: id } : null;
  if (!filter) throw missing();
  const device = await Device.findOne(filter).select('shortId name customer branch').lean();
  if (!device) throw missing();
  noCache(res).json(device);
});

export const deviceLabel = asyncHandler(async (req, res) => {
  noCache(res);
  const width = req.body?.width ?? 40;
  if (!labelWidths.includes(width)) throw new AppError('قياس الملصق غير صالح', 400);
  let calibration;
  try {
    calibration = labelGeometry(width, req.body?.calibration).calibration;
  } catch {
    throw new AppError('إعدادات معايرة الطباعة غير صالحة', 400);
  }
  const origin = labelOrigin();
  const { id } = req.params;
  if (!/^[a-f\d]{24}$/i.test(id)) throw missing();
  // Concurrent first previews must all print the same token, even on legacy records.
  await Device.updateOne({ _id: id, qrToken: { $exists: false } },
    { $set: { qrToken: newToken() } }, { timestamps: false });
  const device = await Device.findById(id).select('shortId name deviceType connectedDeviceType +qrToken').lean();
  if (!device) throw missing();
  if (!device.qrToken) return res.json({ active: false });
  const url = `${origin}/d/${device.qrToken}`;
  const label = await renderDeviceLabel(device, url, width, calibration);
  res.json({ active: true, url, width, calibration, shortId: device.shortId, ...label });
});

export const changeDeviceQr = asyncHandler(async (req, res) => {
  noCache(res);
  const { action } = req.body || {};
  if (!['revoke', 'reissue'].includes(action)) throw new AppError('عملية غير صالحة', 400);
  if (!/^[a-f\d]{24}$/i.test(req.params.id)) throw missing();
  const qrToken = action === 'revoke' ? null : newToken();
  const result = await Device.updateOne({ _id: req.params.id }, { $set: { qrToken } });
  if (!result.matchedCount) throw missing();
  res.json({ active: Boolean(qrToken) });
});
