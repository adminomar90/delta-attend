import { randomBytes, createHash, randomInt } from 'node:crypto';
import { mkdir, writeFile, unlink } from 'node:fs/promises';
import path from 'node:path';
import multer from 'multer';
import sharp from 'sharp';
import { AppError, asyncHandler } from '../shared/errors.js';
import { NetworkDeviceModel } from '../infrastructure/db/models/NetworkDeviceModel.js';
import { Limit } from './models.js';

export function ensure(ok, message = 'تحقق من البيانات المدخلة', status = 400) {
  if (!ok) throw new AppError(message, status);
}
export const hash = (value) => createHash('sha256').update(value).digest('hex');
export const secret = () => randomBytes(32).toString('base64url');
export function field(value, max, min = 0) {
  const text = typeof value === 'string' ? value.trim() : '';
  ensure(text.length >= min && text.length <= max, 'تحقق من طول الحقول المطلوبة');
  return text;
}
export function phoneNumber(input) {
  let number = field(input, 30, 8)
    .replace(/[\s()+-]/g, '')
    .replace(/[٠-٩]/g, (n) => n.charCodeAt(0) - 1632)
    .replace(/^00/, '');
  if (/^07\d{9}$/.test(number)) number = '964' + number.slice(1);
  ensure(/^\d{8,15}$/.test(number) && !/^(\d)\1+$/.test(number), 'رقم الهاتف غير صالح');
  return number;
}
export async function quota(key, max, minutes) {
  const span = minutes * 60000;
  const bucket = Math.floor(Date.now() / span);
  const result = await Limit.findOneAndUpdate(
    { _id: hash(key + ':' + bucket) },
    { $inc: { count: 1 }, $setOnInsert: { expires: new Date((bucket + 1) * span) } },
    { upsert: true, new: true },
  );
  ensure(result.count <= max, 'محاولات كثيرة، حاول لاحقاً', 429);
}
export const throttle = (key, max) =>
  asyncHandler(async (req, res, next) => {
    await quota(key + req.socket.remoteAddress + ':' + req.ip, max, 15);
    next();
  });
const issues = {
  CAMERA: ['لا توجد صورة', 'صورة مشوشة', 'الرؤية الليلية'],
  NVR: ['توقف التسجيل', 'تعذر استرجاع التسجيل', 'خلل التخزين'],
  SWITCH: ['منفذ متوقف', 'انقطاع التغذية PoE', 'تقطّع الشبكة'],
  ROUTER: ['انقطاع الإنترنت', 'بطء الاتصال'],
  ACCESS_POINT: ['ضعف التغطية', 'اختفاء الشبكة'],
  IP_PHONE: ['تعذر الاتصال', 'انقطاع الصوت'],
  IP_PBX: ['تعطل التحويلات', 'انقطاع المكالمات'],
  SERVER: ['الخدمة متوقفة', 'بطء الأداء', 'مشكلة تخزين'],
  FIRE_ALARM: ['إنذار كاذب', 'خلل بالحساسات', 'بطارية اللوحة'],
  FINGERPRINT: ['تعذر قراءة البصمة', 'تعذر مزامنة الحضور'],
  FIREWALL: ['حجب خدمة', 'فشل الاتصال'],
  PRINTER: ['توقف الطباعة', 'انحشار ورق'],
  UPS: ['انقطاع المنفذ', 'ضعف الاتصال'],
};
export async function identify(token) {
  ensure(typeof token === 'string' && /^[\w-]{32}$/.test(token), 'رمز غير صالح', 404);
  const device = await NetworkDeviceModel.findOne({ qrToken: token })
    .select('customer branch deviceType maintenanceProject')
    .lean();
  ensure(device, 'رمز غير صالح', 404);
  return { device, options: [...(issues[device.deviceType] || []), 'الجهاز لا يعمل', 'أخرى'] };
}
export async function challenge(token) {
  const a = randomInt(2, 10),
    b = randomInt(1, 10),
    id = secret();
  await Limit.create({
    _id: hash(token + id),
    answer: String(a + b),
    expires: new Date(Date.now() + 900000),
  });
  return { question: a + ' + ' + b, id };
}
export async function verifyAnswer({ token, id, answer }) {
  ensure(typeof token === 'string' && /^[\w-]{32}$/.test(token), 'رمز غير صالح');
  const item = await Limit.findOneAndDelete({
    _id: hash(token + field(id, 50, 43)),
    expires: { $gt: new Date() },
  });
  ensure(
    item && item.answer === field(answer, 3).replace(/[٠-٩]/g, (n) => n.charCodeAt(0) - 1632),
    'التحقق غير صحيح أو انتهت صلاحيته',
  );
}

// Bound peak memory across concurrent multipart requests, including image decoding.
let inFlight = 0;
export function reserveUpload(req, res, next) {
  if (inFlight >= 3) return next(new AppError('الرفع مشغول، حاول بعد قليل', 429));
  if (!req.is('multipart/form-data')) return next(new AppError('صيغة الطلب غير صالحة', 400));
  inFlight++;
  let held = true;
  const release = () => {
    if (held) inFlight--;
    held = false;
  };
  res.once('finish', release);
  res.once('close', release);
  next();
}

const directory = path.resolve('private-uploads/maintenance-tickets');
export const mediaPath = (key) => path.join(directory, key);
export const upload = multer({
  storage: multer.memoryStorage(),
  fileFilter(req, file, cb) {
    const supported = ['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/quicktime'];
    if (!supported.includes(file.mimetype)) return cb(new AppError('نوع المرفق غير مدعوم', 400));
    cb(null, true);
  },
  limits: {
    files: 4,
    fileSize: 12 * 1024 * 1024,
    fields: 16,
    fieldSize: 16000,
  },
}).array('media', 4);

// Only accept self-contained ISO base media files. Serve them as downloads.
function video(buffer) {
  const boxes = new Set();
  let pos = 0;
  while (pos + 8 <= buffer.length) {
    const size = buffer.readUInt32BE(pos);
    const label = buffer.toString('ascii', pos + 4, pos + 8);
    if (
      ![
        'ftyp',
        'moov',
        'mdat',
        'free',
        'wide',
        'skip',
        'moof',
        'sidx',
        'mfra',
        'uuid',
        'pnot',
        'meta',
      ].includes(label)
    )
      return false;
    if ((!pos && label !== 'ftyp') || size < 8 || pos + size > buffer.length) return false;
    boxes.add(label);
    pos += size;
  }
  return (
    pos === buffer.length &&
    boxes.has('ftyp') &&
    boxes.has('mdat') &&
    boxes.has('moov') &&
    /^(isom|mp4[12]|qt  |avc1|M4V |iso[2-9])$/.test(buffer.toString('ascii', 8, 12)) &&
    buffer.includes('vide') &&
    buffer.includes('trak') &&
    buffer.includes('mdia') &&
    buffer.includes('hdlr') &&
    buffer.includes('mvhd')
  );
}
export async function saveMedia(ticket, files, kind, save) {
  ensure(ticket.files.length + files.length <= 60, 'بلغت المرفقات الحد الأقصى');
  const written = [];
  try {
    for (const { buffer, mimetype } of files) {
      let data, mime;
      if (['video/mp4', 'video/quicktime'].includes(mimetype) && video(buffer)) {
        data = buffer;
        mime = mimetype;
      } else {
        ensure(['image/jpeg', 'image/png', 'image/webp'].includes(mimetype), 'صيغة الملف غير مدعومة');
        const image = sharp(buffer, { limitInputPixels: 32000000 });
        const metadata = await image.metadata().catch(() => null);
        ensure(['jpeg', 'png', 'webp'].includes(metadata?.format), 'الصورة غير صالحة');
        data = await image
          .rotate()
          .resize(2200, 2200, { fit: 'inside', withoutEnlargement: true })
          .jpeg({ quality: 86 })
          .toBuffer()
          .catch(() => null);
        ensure(data, 'تعذر قراءة الصورة');
        mime = 'image/jpeg';
      }
      await mkdir(directory, { recursive: true, mode: 0o700 });
      const key = secret();
      await writeFile(mediaPath(key), data, { flag: 'wx', mode: 0o600 });
      written.push(key);
      ticket.files.push({ key, mime, size: data.length, kind });
    }
    await save();
  } catch (error) {
    await Promise.allSettled(written.map((key) => unlink(mediaPath(key))));
    throw error;
  }
}
