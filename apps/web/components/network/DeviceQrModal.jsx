'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../../lib/api';

import { labelWidths } from '../../../../shared/deviceLabels.mjs';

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

async function printLabel(png, width) {
  const frame = document.createElement('iframe');
  frame.style.cssText = 'position:fixed;width:1px;height:1px;left:-9999px;border:none';
  document.body.appendChild(frame);
  const win = frame.contentWindow;
  try {
    const doc = win.document;
    const style = doc.createElement('style');
    style.textContent = `@page{size:${width}mm 30mm;margin:0}html,body,img{display:block;width:${width}mm;height:30mm;margin:0;padding:0;border:0}`;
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
  const request = useRef(0);
  const [label, setLabel] = useState(null);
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
    setLabel(null);
    try {
      if (action) await api.post(path + '/change', { action });
      const result = await api.post(path + '/label', { width });
      if (index === request.current) setLabel(result);
    } catch (err) {
      if (index === request.current) setError(err.message || 'تعذر تجهيز الملصق');
    } finally {
      if (index === request.current) setBusy(false);
    }
  }

  useEffect(() => {
    load();
    return () => {
      request.current++;
    };
  }, [deviceId, width]);

  function selectSize(event) {
    const next = Number(event.target.value);
    setLabel(null);
    setWidth(next);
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
        {busy && <p role="status">جارٍ تجهيز الملصق…</p>}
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
              src={'data:image/png;base64,' + label.png}
              alt="معاينة ملصق الجهاز"
              style={{ width: '100%', display: 'block', border: '1px solid #ccd6df', borderRadius: 8 }}
            />
            <p>
              اختر ورق <bdi>{width} × 30 mm</bdi>، بحجم فعلي 100% ومن دون هوامش.
            </p>
            <div className="form-actions" style={{ flexWrap: 'wrap', gap: 8 }}>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() =>
                  printLabel(label.png, label.width).catch(() => setError('تعذرت الطباعة. جرّب تحميل PDF.'))
                }
              >
                طباعة
              </button>
              <a
                className="btn btn-soft"
                download={`${label.shortId}-${label.width}x30mm.pdf`}
                href={'data:application/pdf;base64,' + label.pdf}
              >
                تحميل PDF
              </a>
              <a className="btn btn-soft" href={label.url} target="_blank" rel="noreferrer">
                فتح الرابط
              </a>
            </div>
          </>
        )}
        {label && !label.active && <p role="status">رمز الجهاز ملغى. يمكن لمسؤول الأجهزة إصدار رمز جديد.</p>}
        {canManage && label && (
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
