import { randomBytes } from 'node:crypto';
import { env } from '../../config/env.js';
import { NetworkDeviceModel as Device } from '../../infrastructure/db/models/NetworkDeviceModel.js';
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

export const deviceLabel = asyncHandler(async (req, res) => {
  noCache(res);
  const origin = labelOrigin();
  const { id } = req.params;
  if (!/^[a-f\d]{24}$/i.test(id)) throw missing();
  // Concurrent first previews must all print the same token, even on legacy records.
  await Device.updateOne({ _id: id, qrToken: { $exists: false } },
    { $set: { qrToken: newToken() } }, { timestamps: false });
  const device = await Device.findById(id).select('name deviceType connectedDeviceType +qrToken').lean();
  if (!device) throw missing();
  if (!device.qrToken) return res.json({ active: false });
  const url = `${origin}/d/${device.qrToken}`;
  const label = await renderDeviceLabel(device, url);
  res.json({ active: true, url, ...label });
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
