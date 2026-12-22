'use client';

import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { states } from '../../../../shared/maintenance.mjs';
import './tickets.css';

const base = '/maintenance-tickets/public/';
const date = (value) => new Date(value).toLocaleString('ar-IQ', { timeZone: 'Asia/Baghdad' });

export default function PublicMaintenance({ token }) {
  const [mode, setMode] = useState(token ? '' : 'track');
  const [options, setOptions] = useState(null);
  const [ticket, setTicket] = useState(null);
  const [receipt, setReceipt] = useState(null);
  const [code, setCode] = useState('');
  const [stars, setStars] = useState(0);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [busy, setBusy] = useState(false);

  async function request(fn) {
    setError('');
    setInfo('');
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  function view(track, action) {
    return request(async () => {
      const result = await api.post(base + 'track', { track, action, rating: stars, message });
      setTicket(result);
      setCode(track);
      if (action) {
        setMessage('');
        setInfo(action === 'rate' ? 'شكراً لتقييمك' : 'تمت إعادة فتح الطلب');
      }
    });
  }
  useEffect(() => {
    if (!token && location.hash) view(location.hash.slice(1));
  }, [token]);
  const load = async () => setOptions(await api.post(base + 'options', { token }));
  function create(e) {
    e.preventDefault();
    const body = new FormData(e.currentTarget);
    body.set('id', options.id);
    body.set('token', token);
    if (!body.get('media')?.size) body.delete('media');
    request(async () => {
      try {
        const result = await api.post(base + 'create', body);
        setReceipt({ number: result.number, url: location.origin + '/maintenance-track#' + result.track });
        setCode(result.track);
        setTicket(null);
        setStars(0);
        setMessage('');
        setMode('success');
      } catch (err) {
        await load().catch(() => setOptions(null));
        throw err;
      }
    });
  }
  return (
    <section className="mnt mnt-public" aria-busy={busy}>
      {token && (
        <div className="mnt-actions">
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy}
            onClick={() => {
              setMode('new');
              setOptions(null);
              request(load);
            }}
          >
            طلب صيانة
          </button>
          <button
            type="button"
            className="btn btn-soft"
            disabled={busy}
            onClick={() => {
              setError('');
              setInfo('');
              setMode('track');
              if (mode === 'success') view(code);
            }}
          >
            متابعة طلب صيانة
          </button>
        </div>
      )}
      {mode === 'new' && options && (
        <form onSubmit={create} className="mnt-stack">
          <label>
            اسم الزبون
            <input name="requester" autoComplete="name" required minLength={2} maxLength={100} />
          </label>
          <label>
            رقم الهاتف
            <input
              name="phone"
              type="tel"
              autoComplete="tel"
              dir="ltr"
              required
              minLength={8}
              maxLength={30}
            />
          </label>
          <label>
            نوع المشكلة
            <select name="issue" required defaultValue="">
              <option value="">اختر المشكلة</option>
              {options.options.map((o) => (
                <option key={o}>{o}</option>
              ))}
            </select>
          </label>
          <label>
            وصف المشكلة
            <textarea name="description" rows={4} required minLength={5} maxLength={2000} />
          </label>
          <label>
            الوقت المناسب للتواصل
            <input name="contactTime" placeholder="مثلاً من ٩ صباحاً إلى ١٢ ظهراً" maxLength={100} />
          </label>
          <label>
            صور أو فيديو اختياري
            <input
              name="media"
              type="file"
              multiple
              accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime"
            />
          </label>
          <small>حتى ٤ ملفات، ١٢ ميغابايت لكل ملف. لا ترفق كلمات مرور أو معلومات حساسة.</small>
          <label>
            للتحقق، ما ناتج <bdi dir="ltr">{options.question}</bdi>؟
            <input key={options.id} name="answer" inputMode="numeric" required maxLength={2} />
          </label>
          <button className="btn btn-primary" disabled={busy}>
            إرسال الطلب
          </button>
        </form>
      )}
      {mode === 'success' && (
        <div className="mnt-stack" role="status">
          <strong>تم استلام طلب الصيانة بنجاح</strong>
          <bdi>{receipt.number}</bdi>
          <p>احتفظ بهذا الرابط السري لمتابعة طلبك وتقييم الخدمة. لا تشاركه مع الآخرين.</p>
          <input
            aria-label="رابط المتابعة"
            dir="ltr"
            readOnly
            value={receipt.url}
            onFocus={(e) => e.target.select()}
          />
          <div className="mnt-actions">
            <button
              className="btn btn-soft"
              onClick={() =>
                request(async () => {
                  if (!navigator.clipboard) throw Error('حدّد الرابط أعلاه وانسخه يدوياً');
                  await navigator.clipboard.writeText(receipt.url);
                  setInfo('تم النسخ');
                })
              }
            >
              نسخ الرابط
            </button>
            <a className="btn btn-primary" href={receipt.url}>
              متابعة الطلب
            </a>
          </div>
        </div>
      )}
      {mode === 'track' && !ticket && (
        <form
          className="mnt-stack"
          onSubmit={(e) => {
            e.preventDefault();
            view(code.trim().split('#').pop());
          }}
        >
          <label>
            رابط المتابعة السري
            <input
              value={code}
              onChange={(e) => setCode(e.target.value)}
              required
              dir="ltr"
              autoComplete="off"
            />
          </label>
          <button className="btn btn-primary" disabled={busy}>
            عرض حالة الطلب
          </button>
        </form>
      )}
      {mode === 'track' && ticket && (
        <div className="mnt-stack">
          <bdi>{ticket.number}</bdi>
          <strong className="mnt-pill">{states[ticket.status]}</strong>
          <div>
            {ticket.issue} · {date(ticket.createdAt)}
          </div>
          {ticket.visit && <div>موعد الزيارة بتوقيت بغداد · {date(ticket.visit)}</div>}
          {ticket.comments.map((c, i) => (
            <div key={i}>
              <small>{date(c.at)}</small>
              <p>{c.text}</p>
            </div>
          ))}
          {['CLOSED', 'RESOLVED'].includes(ticket.status) && (
            <>
              {ticket.rating ? (
                <div>تقييمك {ticket.rating} من ٥</div>
              ) : (
                <div dir="ltr">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button
                      key={n}
                      className="mnt-star"
                      aria-label={n + ' من 5'}
                      aria-pressed={stars === n}
                      onClick={() => setStars(n)}
                    >
                      {stars >= n ? '★' : '☆'}
                    </button>
                  ))}
                </div>
              )}
              <label>
                تعليق الخدمة أو سبب إعادة الفتح
                <textarea maxLength={1000} value={message} onChange={(e) => setMessage(e.target.value)} />
              </label>
              {!ticket.rating && (
                <button
                  className="btn btn-primary"
                  disabled={!stars || busy}
                  onClick={() => view(code, 'rate')}
                >
                  إرسال التقييم
                </button>
              )}
              <button
                className="btn btn-soft"
                disabled={busy || message.trim().length < 3}
                onClick={() => view(code, 'reopen')}
              >
                طلب إعادة فتح التذكرة
              </button>
            </>
          )}
          <div className="mnt-actions">
            <button className="btn btn-soft" disabled={busy} onClick={() => view(code)}>
              تحديث الحالة
            </button>
            <button
              className="btn btn-soft"
              disabled={busy}
              onClick={() => {
                if (!token) history.replaceState(null, '', location.pathname);
                setTicket(null);
                setCode('');
                setStars(0);
                setMessage('');
                setInfo('');
              }}
            >
              طلب آخر
            </button>
          </div>
        </div>
      )}
      {busy && <p role="status">جارٍ تنفيذ الطلب…</p>}
      {error && <p role="alert">{error}</p>}
      {info && <p role="status">{info}</p>}
    </section>
  );
}
