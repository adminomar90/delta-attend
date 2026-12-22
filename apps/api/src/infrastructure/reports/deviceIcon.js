// At 6 mm wide, a two-unit stroke covers three dots on a 203 dpi printer.
const phone = '<path fill="black" d="M5 3h5l2 7-4 3q4 8 11 11l3-4 7 2v5q-1 4-8 2Q7 24 3 11 1 5 5 3Z"/>';
const icons = {
  CAMERA: `<path d="M2 32 90 2Q112-4 119 24L48 49Q39 31 26 32ZM3 36H13L12 50Q6 48 3 36M49 53 118 28Q117 40 107 43L48 65Z"/>
    <ellipse cx="29" cy="52" rx="19" ry="14" transform="rotate(46 29 52)"/>
    <ellipse cx="29" cy="52" rx="12" ry="8" fill="white" transform="rotate(46 29 52)"/>
    <circle cx="29" cy="52" r="5"/>
    <path d="M69 62 81 58V70H103V61H117V89H103V81H76Q69 81 69 74Z"/>`,
  SWITCH: `<path d="M0 17Q0 12 6 9L27 0H273L294 9Q300 12 300 17V42Q300 50 292 50H8Q0 50 0 42Z"/>
    <path fill="white" d="M15 12 31 5H269L285 12ZM12 18H220V44H12Z"/>
    ${Array.from({ length: 5 }, (_, i) => `<path transform="translate(${17 + i * 41} 22)" d="M0 0H34V14H26V18H8V14H0Z"/>`).join('')}
    ${[239, 259, 279].map((x) => `<circle cx="${x}" cy="24" r="4" fill="white"/><circle cx="${x}" cy="38" r="4" fill="white"/>`).join('')}`,
  ROUTER:
    '<rect x="2" y="17" width="28" height="10" rx="2"/><path d="M6 17 4 6m22 11 2-11M7 22h1m5 0h1m5 0h5M11 9q5-5 10 0m-7 4q2-2 4 0"/>',
  ACCESS_POINT:
    '<path stroke-width="3" d="M2 11Q16-1 30 11M6 16q10-9 20 0M10 21q6-6 12 0"/><circle cx="16" cy="26" r="1.6" fill="black"/>',
  NVR: '<path d="M2 14 7 7h18l5 7v11H2ZM2 14h28M7 20h10"/><circle cx="24" cy="20" r="1.6" fill="black"/>',
  IP_PHONE: phone,
  IP_PBX: phone,
  SERVER: '<path d="M4 4h24v24H4ZM4 12h24M4 20h24M9 8h6m-6 8h6m-6 8h6M23 8h.5M23 16h.5M23 24h.5"/>',
  FINGERPRINT:
    '<path d="M4 14a12 12 0 0 1 24 0v6M3 22l1-3M7 25q2-5 2-11a7 7 0 0 1 14 0q0 7 3 12M11 28q3-7 3-14m4 0q0 9 4 15m-6 0 1-3"/>',
  FIRE_ALARM:
    '<rect x="3" y="3" width="26" height="26" rx="2"/><path fill="black" stroke="none" d="M13 25Q3 22 9 13l2 3q4-4 2-10 10 8 5 16l-4-5q-3 4-1 8Z"/><path d="M21 10h4m-3 6h3m-3 6h3"/>',
  FIREWALL: '<path d="M2 5h28v22H2ZM2 12h28M2 20h28M16 5v7m0 8v7M9 12v8m14-8v8"/>',
  PRINTER: '<path d="M8 10V3h16v7M8 23H3V10h26v13h-5M8 18h16v11H8Zm5 5h6M23 14h1"/>',
  UPS: '<path d="M3 7h26v18H3ZM9 25v-6m5 6v-6m5 6v-6m5 6v-6M12 7v5h8V7"/>',
  OTHER: '<rect x="3" y="5" width="26" height="18" rx="2"/><path d="M16 23v5m-6 0h12"/>',
};

function legacyType(value) {
  const name = String(value).replace(/[_-]/g, ' ');
  if (/بصم|finger\s*print|biometric/i.test(name)) return 'FINGERPRINT';
  if (/حريق|fire\s*alarm|\bfacp\b/i.test(name)) return 'FIRE_ALARM';
  if (/هاتف|تلفون|تليفون|phone|voip/i.test(name)) return 'IP_PHONE';
  if (/كامير|camera|cctv/i.test(name)) return 'CAMERA';
  if (/سوي[جتش]|سويتش|switch/i.test(name)) return 'SWITCH';
  if (/راوتر|router/i.test(name)) return 'ROUTER';
  if (/مسجل|\bnvr\b/i.test(name)) return 'NVR';
  if (/سيرفر|خادم|server/i.test(name)) return 'SERVER';
  if (/نقطة وصول|access\s*point|\bap\b/i.test(name)) return 'ACCESS_POINT';
}

export function labelDeviceType({ deviceType, name, connectedDeviceType }) {
  // UPS identifies switch port records in the network panel.
  let type = deviceType;
  if (type === 'UPS') type = legacyType(connectedDeviceType) || 'UPS';
  if (!type || type === 'OTHER') type = legacyType(name);
  return Object.hasOwn(icons, type) ? type : 'OTHER';
}

export function deviceIcon(device, size = 144) {
  const type = labelDeviceType(device);
  const drawing = icons[type];
  if (type === 'CAMERA' || type === 'SWITCH') {
    const [w, h] = type === 'CAMERA' ? [120, 90] : [300, 50];
    return Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${Math.round((size * h) / w)}" viewBox="0 0 ${w} ${h}">${drawing}</svg>`,
    );
  }
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 32 32"
    fill="none" stroke="black" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${drawing}</svg>`);
}
