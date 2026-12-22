import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import sharp from 'sharp';
import { labelGeometry, labelHeight } from '../../../../../shared/deviceLabels.mjs';
import { deviceIcon, labelDeviceType } from './deviceIcon.js';

const logo = fileURLToPath(
  new URL('../../../../web/public/brand/delta-wordmark-transparent.png', import.meta.url),
);
const fontfile = fileURLToPath(new URL('./fonts/arialbd.ttf', import.meta.url));
const cairo = fileURLToPath(new URL('./fonts/cairo.ttf', import.meta.url));
const mm = 72 / 25.4;

const captions = {
  CAMERA: 'Camera',
  SWITCH: 'Switch',
  ROUTER: 'Router',
  NVR: 'NVR',
  ACCESS_POINT: 'Access Point',
  IP_PHONE: 'IP Phone',
  IP_PBX: 'IP PBX',
  SERVER: 'Server',
  FIRE_ALARM: 'Fire Alarm',
  FINGERPRINT: 'Fingerprint',
  PRINTER: 'Printer',
  FIREWALL: 'Firewall',
  UPS: 'Switch Port',
  OTHER: 'Device',
};

async function textLayer(value, size, width, height, x, y, heavy = true) {
  const text = value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  const { data, info } = await sharp({
    text: {
      text,
      font: heavy ? `Cairo Heavy ${size}` : `Arial Bold ${size}`,
      fontfile: heavy ? cairo : fontfile,
      rgba: true,
    },
  })
    .resize(width, height, { fit: 'inside', withoutEnlargement: true })
    .png()
    .toBuffer({ resolveWithObject: true });
  return { input: data, left: Math.round(x - info.width / 2), top: Math.round(y - info.height / 2) };
}

// One monochrome master at 24 dots/mm for the preview, print and PDF.
export async function renderDeviceLabel(device, url, widthMm = 40, calibration) {
  const layout = labelGeometry(widthMm, calibration);
  const { pageWidth: width, pageHeight, artWidth, artHeight, left, top, ratio, inset } = layout;
  if (!/^DP-\d{3,}$/.test(device.shortId)) throw new Error('Missing device short ID');
  const split = 506 + (widthMm - 40) * 10;
  const qrBox = Math.floor((split - 10) * ratio);
  // Leave extra feed clearance below the ID and a wider gutter at the trailing edge.
  const rightEdge = width - 50;
  const center = (rightEdge + split + 30) / 2;
  const rightWidth = rightEdge - split - 30;
  const type = labelDeviceType(device);
  const stacked = type === 'SWITCH';
  const iconWidth = stacked
    ? Math.min(432, Math.round(rightWidth * 0.82))
    : Math.round(Math.min(type === 'CAMERA' ? 184 : 142, rightWidth * 0.36));
  const iconHeight = Math.round(iconWidth * (stacked ? 1 / 6 : type === 'CAMERA' ? 0.75 : 1));
  const captionWidth = stacked ? rightWidth : rightWidth - iconWidth - 18;
  const logoWidth = Math.round(Math.min(552, rightWidth * 0.96));
  const badgeWidth = Math.round(rightWidth * 0.87);
  const modules = QRCode.create(url, { errorCorrectionLevel: 'M' }).modules.size;
  // Render whole modules at the final resolution, with a four-module quiet zone.
  const qrCenter = Math.round((split * ratio) / 2);
  const scale = Math.floor(
    Math.min(qrBox / (modules + 8), (2 * (qrCenter - inset)) / modules, (artHeight - 2 * inset) / modules),
  );
  const side = scale * (modules + 8);
  const qr = await QRCode.toBuffer(url, { errorCorrectionLevel: 'M', margin: 4, scale });
  const wordmark = await sharp(logo)
    .ensureAlpha()
    .extractChannel('alpha')
    .negate()
    .resize(logoWidth)
    .png()
    .toBuffer();
  const rules =
    Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="720" fill="none" stroke="black" stroke-width="8">
    <path d="M${split} 40V600 M${split + 30} 378H${rightEdge}"/>
    <rect x="${center - badgeWidth / 2}" y="489" width="${badgeWidth}" height="111" rx="23"/>
  </svg>`);
  const caption = captions[type].toUpperCase();
  const lines = caption.length >= 10 ? caption.split(' ') : [caption];
  const layers = [
    { input: rules, left: 0, top: 0 },
    { input: wordmark, left: Math.round(center - logoWidth / 2), top: Math.round(80 - logoWidth * 0.079) },
    await textLayer('Managed by Delta Plus', 90, rightWidth, 53, center, 164, false),
    {
      input: deviceIcon(device, iconWidth),
      left: stacked ? Math.round(center - iconWidth / 2) : split + 30,
      top: Math.round((stacked ? 237 : 284) - iconHeight / 2),
    },
    ...(await Promise.all(
      lines.map((line, index) =>
        textLayer(
          line,
          125,
          captionWidth,
          lines.length > 1 ? 61 : stacked ? 73 : 104,
          stacked ? center : rightEdge - captionWidth / 2,
          stacked ? 324 : 284 + (index - (lines.length - 1) / 2) * 76,
        ),
      ),
    )),
    await textLayer('امسح لطلب الصيانة', 130, rightWidth - 8, 78, center, 433),
    await textLayer(device.shortId, 121, badgeWidth - 40, 76, center, 544),
  ];
  const original = await sharp({ create: { width, height: pageHeight, channels: 3, background: 'white' } })
    .composite(layers)
    .png()
    .toBuffer();
  const artwork = await sharp(original).resize(artWidth, artHeight, { fit: 'inside' }).png().toBuffer();
  const image = await sharp({ create: { width, height: pageHeight, channels: 3, background: 'white' } })
    .composite([
      { input: artwork, left, top },
      {
        input: qr,
        left: left + qrCenter - Math.floor(side / 2),
        top: top + Math.floor((artHeight - side) / 2),
      },
    ])
    .png()
    .toBuffer();
  const png = await sharp(image).flatten().threshold(160).png().toBuffer();
  const doc = new PDFDocument({ size: [widthMm * mm, labelHeight * mm], margin: 0 });
  const chunks = [];
  const pdf = new Promise((resolve, reject) => {
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks).toString('base64')));
    doc.on('error', reject);
  });
  doc.image(png, 0, 0, { width: widthMm * mm, height: labelHeight * mm });
  doc.end();
  return { png: png.toString('base64'), pdf: await pdf };
}
