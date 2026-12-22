'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../../lib/api';

import {
  labelWidths,
  labelHeight,
  safetyMm,
  defaultCalibration,
  portableCalibration,
  labelGeometry,
} from '../../../../shared/deviceLabels.mjs';

const sizeKey = 'delta-plus.device-label-width';
function preferredWidth() {
  try {
    const value = Number(localStorage.getItem(sizeKey));
    if (labelWidths.includes(value)) return value;
  } catch {
    /* Printing also works when browser storage is disabled. */
  }
  return 40;
}

const calibrationKey = (width) => 'delta-plus.label-calibration.' + width;

function readCalibration(width) {
  try {
    const raw = localStorage.getItem(calibrationKey(width));
    if (raw) return labelGeometry(width, JSON.parse(raw)).calibration;
  } catch {
    /* Invalid or unavailable browser storage. */
  }
  return defaultCalibration;
}

function Adjustment({ name, label, value, min, max, step, unit, onChange }) {
  function update(v) {
    onChange(name, Number(Math.min(max, Math.max(min, v)).toFixed(1)));
  }
  return (
    <div style={{ display: 'grid', gap: 4 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
        <label htmlFor={'qr-' + name}>{label}</label>
        <bdi dir="ltr">
          {value} {unit}
        </bdi>
      </div>
      <div dir="ltr" style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
        <button
          type="button"
          className="btn btn-soft btn-sm"
          aria-label={'تقليل ' + label}
          disabled={value <= min}
          onClick={() => update(value - step)}
        >
          −
        </button>
        <input
          style={{ flex: 1, minWidth: 0 }}
          id={'qr-' + name}
          type="range"
          value={value}
          min={min}
          max={max}
          step={step}
          onChange={(e) => update(Number(e.target.value))}
        />
        <button
          type="button"
          className="btn btn-soft btn-sm"
          aria-label={'زيادة ' + label}
          disabled={value >= max}
          onClick={() => update(value + step)}
        >
          +
        </button>
      </div>
    </div>
  );
}

async function printLabel(png, width) {
  const frame = document.createElement('iframe');
  frame.style.cssText = `position:fixed;width:${width}mm;height:${labelHeight}mm;left:-9999px;border:0;`;
  document.body.appendChild(frame);
  const win = frame.contentWindow;
  try {
    const doc = win.document;
    const style = doc.createElement('style');
    style.textContent = `
      @page { size: ${width}mm ${labelHeight}mm; margin: 0; }
      html, body, img {
        display: block; box-sizing: border-box;
        width: ${width}mm; height: ${labelHeight}mm;
        margin: 0; padding: 0; border: 0; line-height: 0;
        max-width: none; max-height: none;
        zoom: 1 !important; transform: none !important;
      }
      img { object-fit: contain; break-inside: avoid; print-color-adjust: exact; }
      img + img { break-before: page; page-break-before: always; }
    `;
    doc.head.appendChild(style);
    const img = doc.createElement('img');
    img.src = 'data:image/png;base64,' + png;
    doc.body.appendChild(img);
    await img.decode();
    win.addEventListener('afterprint', () => frame.remove(), { once: true });
    win.print();
  } catch (err) {
    frame.remove();
    throw err;
  }
}

export default function DeviceQrModal({ deviceId, canManage, onClose }) {
  const [width, setWidth] = useState(preferredWidth);
  const [calibration, setCalibration] = useState(() => readCalibration(width));
  const [storageWarning, setStorageWarning] = useState(false);
  const { maxX, maxY } = labelGeometry(width, calibration);
  const request = useRef(0);
  const [label, setLabel] = useState(null);
  const imageUrl = label?.active ? 'data:image/png;base64,' + label.png : undefined;
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);
  const path = '/network-docs/qr/' + deviceId;

  async function load(action) {
    if (
      action &&
      !window.confirm(
        action === 'revoke'
          ? 'إلغاء الرمز؟ ستتوقف جميع الملصقات المطبوعة لهذا الجهاز عن العمل.'
          : 'إصدار رمز جديد؟ سيُلغى الرمز السابق ويجب استبدال الملصق.',
      )
    )
      return;
    const index = ++request.current;
    setBusy(true);
    setError('');
    if (action) setLabel(null);
    try {
      if (action) await api.post(path + '/change', { action });
      const result = await api.post(path + '/label', { width, calibration });
      if (index === request.current) setLabel(result);
    } catch (err) {
      if (index === request.current) {
        setLabel(null);
        setError(err.message || 'تعذر تجهيز الملصق');
      }
    } finally {
      if (index === request.current) setBusy(false);
    }
  }

  useEffect(() => {
    const timer = setTimeout(() => load(), 160);
    return () => {
      clearTimeout(timer);
      request.current++;
    };
  }, [deviceId, width, calibration]);

  function adjust(name, value) {
    const next =
      name === 'reset'
        ? defaultCalibration
        : name === 'portable'
          ? portableCalibration
          : labelGeometry(width, { ...calibration, [name]: value }).calibration;
    request.current++;
    setBusy(true);
    setError('');
    setCalibration({ ...next });
    try {
      localStorage.setItem(calibrationKey(width), JSON.stringify(next));
      setStorageWarning(false);
    } catch {
      setStorageWarning(true);
    }
  }

  function selectSize(event) {
    const next = Number(event.target.value);
    setLabel(null);
    setWidth(next);
    setBusy(true);
    setCalibration(readCalibration(next));
    try {
      localStorage.setItem(sizeKey, String(next));
    } catch {
      /* session only */
    }
  }

  return createPortal(
    <div className="modal-backdrop" dir="rtl" onClick={onClose}>
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="qr-title"
        className="modal-panel"
        style={{ width: 'min(480px, calc(100vw - 24px))', maxHeight: '95dvh', overflow: 'auto' }}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="modal-header">
          <h3 id="qr-title">طباعة QR Code</h3>
          <button type="button" className="btn btn-soft btn-sm" onClick={onClose}>
            إغلاق
          </button>
        </div>
        <label style={{ display: 'grid', gap: 6, marginBottom: 16 }}>
          قياس الملصق بالملم
          <select className="select" dir="ltr" value={width} onChange={selectSize} disabled={busy}>
            {labelWidths.map((value) => (
              <option key={value} value={value}>
                {value} × 30 mm
              </option>
            ))}
          </select>
        </label>
        {label?.active && (
          <details style={{ marginBottom: 12 }}>
            <summary style={{ cursor: 'pointer', fontWeight: 700 }}>
              معايرة الطباعة · <bdi>{calibration.scale}%</bdi>
            </summary>
            <div style={{ display: 'grid', gap: 10, marginTop: 12 }}>
              <button type="button" className="btn btn-soft btn-sm" onClick={() => adjust('portable')}>
                تعويض القصّ لطابعة T50M Pro
              </button>
              <small>إعداد مقترح بحجم 96٪، يحرّك التصميم 0.9 ملم للأعلى و0.6 ملم لليسار.</small>
              <Adjustment
                name="scale"
                label="حجم التصميم"
                min={70}
                max={100}
                step={1}
                value={calibration.scale}
                unit="%"
                onChange={adjust}
              />
              <Adjustment
                name="offsetX"
                label="أفقياً (+ يمين، − يسار)"
                min={-maxX}
                max={maxX}
                step={0.1}
                value={calibration.offsetX}
                unit="mm"
                onChange={adjust}
              />
              <Adjustment
                name="offsetY"
                label="عمودياً (+ أسفل، − أعلى)"
                min={-maxY}
                max={maxY}
                step={0.1}
                value={calibration.offsetY}
                unit="mm"
                onChange={adjust}
              />
              <small>
                تُحفظ المعايرة لهذا القياس في المتصفح. قلّل الحجم لإتاحة حركة أكبر داخل هامش الأمان.
              </small>
              <button type="button" className="btn btn-soft btn-sm" onClick={() => adjust('reset', 0)}>
                استعادة الحجم والتوسيط
              </button>
              {storageWarning && <small role="alert">تعذر حفظ المعايرة على هذا المتصفح.</small>}
            </div>
          </details>
        )}
        {busy && !label && <p role="status">جارٍ تجهيز الملصق…</p>}
        {error && (
          <p role="alert">
            {error}{' '}
            <button className="btn btn-soft" onClick={() => load()}>
              إعادة المحاولة
            </button>
          </p>
        )}
        {label?.active && (
          <>
            <img
              src={imageUrl}
              alt="معاينة ملصق الجهاز"
              aria-busy={busy}
              style={{
                width: '100%',
                height: 'auto',
                display: 'block',
                outline: '1px solid #ccd6df',
                opacity: busy ? 0.5 : 1,
              }}
            />
            <p>
              {busy ? (
                'جارٍ تحديث المعاينة…'
              ) : (
                <>
                  هامش أمان داخلي {safetyMm} ملم · مساحة التصميم{' '}
                  <bdi>
                    {width - 2 * safetyMm} × {labelHeight - 2 * safetyMm} mm
                  </bdi>
                </>
              )}
              <br />
              اختر ورق{' '}
              <bdi>
                {width} × {labelHeight} mm
              </bdi>{' '}
              وطباعة 100% بدون هوامش أو ملاءمة للصفحة.
            </p>
            <div className="form-actions" style={{ flexWrap: 'wrap', gap: 8 }}>
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy}
                onClick={() =>
                  printLabel(label.png, label.width).catch(() => setError('تعذرت الطباعة. جرّب تحميل PDF.'))
                }
              >
                طباعة
              </button>
              <a
                className="btn btn-primary"
                download={`${label.shortId}-${label.width}x${labelHeight}mm.png`}
                aria-disabled={busy}
                href={busy ? undefined : imageUrl}
              >
                حفظ كصورة PNG
              </a>
              <a
                className="btn btn-soft"
                download={`${label.shortId}-${label.width}x30mm.pdf`}
                aria-disabled={busy}
                href={busy ? undefined : 'data:application/pdf;base64,' + label.pdf}
              >
                تحميل PDF
              </a>
              <a className="btn btn-soft" href={label.url} target="_blank" rel="noreferrer">
                فتح الرابط
              </a>
            </div>
            <p style={{ fontSize: 13, marginTop: 10 }}>
              للطابعة المحمولة، احفظ الصورة واستوردها في تطبيق الطابعة على ملصق بقياس{' '}
              <bdi>
                {label.width} × {labelHeight} mm
              </bdi>{' '}
              مع الحفاظ على الصورة كاملة دون قص الحواف البيضاء.
            </p>
          </>
        )}
        {label && !label.active && <p role="status">رمز الجهاز ملغى. يمكن لمسؤول الأجهزة إصدار رمز جديد.</p>}
        {canManage && label && !busy && (
          <div className="form-actions" style={{ marginTop: 18, gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-soft btn-sm" onClick={() => load('reissue')}>
              إعادة إصدار الرمز
            </button>
            {label.active && (
              <button type="button" className="btn btn-danger btn-sm" onClick={() => load('revoke')}>
                إلغاء الرمز
              </button>
            )}
          </div>
        )}
      </section>
    </div>,
    document.body,
  );
}
