import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import sharp from 'sharp';
import { deviceIcon } from './deviceIcon.js';

const logo = fileURLToPath(new URL('../../../../web/public/brand/delta-wordmark-transparent.png', import.meta.url));
const fontfile = fileURLToPath(new URL('./fonts/arialbd.ttf', import.meta.url));
const mm = 72 / 25.4;

async function textLayer(value, size, width, height, x, y) {
  const text = value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  const { data, info } = await sharp({ text: {
    text, font: `Arial Bold ${size}`, fontfile, width, align: 'center', wrap: 'word-char', rgba: true,
  } }).resize(width, height, { fit: 'inside', withoutEnlargement: true }).png().toBuffer({ resolveWithObject: true });
  return { input: data, left: Math.round(x - info.width / 2), top: Math.round(y - info.height / 2) };
}

// One monochrome master at 24 dots/mm for the preview, print and PDF.
export async function renderDeviceLabel(device, url) {
  const modules = QRCode.create(url, { errorCorrectionLevel: 'M' }).modules.size;
  const scale = Math.floor(576 / (modules + 8));
  const side = scale * (modules + 8);
  const qr = await QRCode.toBuffer(url, { errorCorrectionLevel: 'M', margin: 4, scale });
  const wordmark = await sharp(logo).ensureAlpha().extractChannel('alpha').negate().resize(337).png().toBuffer();
  const name = Array.from(device.name.replace(/\s+/g, ' ').trim());
  const caption = name.length > 60 ? name.slice(0, 59).join('') + '…' : name.join('');
  const title = await textLayer(caption || 'DELTA+', 58, 344, 256, 762, 437);
  title.top = Math.min(title.top, 348);
  const layers = [
    { input: qr, left: Math.floor(300 - side / 2), top: Math.floor(300 - side / 2) },
    { input: wordmark, left: 594, top: 62 },
    { input: deviceIcon(device), left: 690, top: 143 },
    title,
    await textLayer('ID  ' + String(device._id).toUpperCase(), 48, 892, 76, 480, 632),
  ];
  const image = await sharp({ create: { width: 960, height: 720, channels: 3, background: 'white' } })
    .composite(layers).png().toBuffer();
  const png = await sharp(image).flatten().threshold(160).png().toBuffer();
  const doc = new PDFDocument({ size: [40 * mm, 30 * mm], margin: 0 });
  const chunks = [];
  const pdf = new Promise((resolve, reject) => {
    doc.on('data', chunk => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks).toString('base64')));
    doc.on('error', reject);
  });
  doc.image(png, 0, 0, { width: 40 * mm, height: 30 * mm });
  doc.end();
  return { png: png.toString('base64'), pdf: await pdf };
}
