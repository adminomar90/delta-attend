'use client';

import PublicMaintenance from '../../../components/maintenance/PublicMaintenance';
import { useEffect, useState } from 'react';
import { companyContact as company } from '../../../../../shared/companyContact.mjs';
import { getApiUrl } from '../../../lib/api';
import { normalizeWhatsappPhone } from '../../../lib/whatsapp';

const phone = normalizeWhatsappPhone(company.primaryPhone);
const maps = process.env.NEXT_PUBLIC_COMPANY_MAP_URL ||
  'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(company.name + ' العراق');
const messages = {
  loading: 'جارٍ التحقق من الرمز…',
  invalid: 'هذا الرمز ملغى أو غير صالح.',
  denied: 'ليس لديك صلاحية عرض معلومات الجهاز.',
  error: 'تعذّر التحقق من الرمز. تحقق من الاتصال وأعد المحاولة.',
  guest: 'معلومات الجهاز متاحة للموظفين المخوّلين فقط.',
};

export default function DeviceVerification({ token }) {
  const [status, setStatus] = useState('loading');
  useEffect(() => {
    let controller;
    async function check() {
      controller?.abort();
      controller = new AbortController();
      const { signal } = controller;
      setStatus('loading');
      const post = path => fetch(getApiUrl() + '/network-docs/qr/' + path, {
        method: 'POST', credentials: 'include', cache: 'no-store', signal,
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }),
      });
      try {
        const verification = await post('verify');
        if (!verification.ok) throw new Error();
        if (!(await verification.json()).active) return setStatus('invalid');
        const response = await post('resolve');
        if (response.status === 401) return setStatus('guest');
        if ([403, 423].includes(response.status)) return setStatus('denied');
        if (response.status === 404) return setStatus('invalid');
        if (!response.ok) throw new Error();
        const { customer, branch, device } = await response.json();
        if (!signal.aborted) window.location.replace(`/network-documentation/${customer}?branch=${branch}&device=${device}`);
      } catch {
        if (!signal.aborted) setStatus('error');
      }
    }
    const restore = event => { if (event.persisted) check(); };
    check();
    window.addEventListener('pageshow', restore);
    return () => { controller.abort(); window.removeEventListener('pageshow', restore); };
  }, [token]);

  return <main dir="rtl" className="digital-id-page">
    <article className="digital-id">
      <img className="digital-id-brand" src="/brand/employee-badge-header.png" alt={company.name} width="638" height="239" />
      <div className="digital-id-body">
        <h1>خدمات أجهزة دلتا بلص</h1>
        <p role="status" className={`digital-id-status digital-id-status-${['denied', 'invalid'].includes(status) ? 'invalid' : 'neutral'}`}>{messages[status]}</p>
        {['guest', 'denied'].includes(status) && <PublicMaintenance key={token} token={token} />}
        {status === 'guest' && <a className="digital-id-link digital-id-link-call" href={`/login?next=${encodeURIComponent('/d/' + token)}`}>الدخول إلى معلومات الجهاز</a>}
        {status === 'error' && <button className="digital-id-link" onClick={() => window.location.reload()}>إعادة المحاولة</button>}
        <footer className="digital-id-company">
          <h2>تواصل مع {company.name}</h2>
          <p dir="ltr">{company.primaryPhone} · <a href={'mailto:' + company.email}>{company.email}</a></p>
          <div className="digital-id-contact-actions">
            <a className="digital-id-link digital-id-link-call" href={'tel:+' + phone}>اتصل بالشركة</a>
            <a className="digital-id-link digital-id-link-whatsapp" href={'https://wa.me/' + phone} target="_blank" rel="noopener noreferrer">مراسلة واتساب</a>
            <a className="digital-id-link" href={maps} target="_blank" rel="noopener noreferrer">الموقع الجغرافي</a>
            <a className="digital-id-link" href={company.websiteUrl} target="_blank" rel="noopener noreferrer">الموقع الرسمي</a>
          </div>
        </footer>
      </div>
    </article>
  </main>;
}
