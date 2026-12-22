'use client';

import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { api, getApiUrl } from '../../../../../lib/api';
import {
  base,
  page,
  date,
  day,
  minutes,
  duration,
  Select,
  History,
  download,
} from '../../../../../components/maintenance/ticketUi';
import { states, priorities, types, isLate } from '../../../../../../../shared/maintenance.mjs';
import '../../../../../components/maintenance/tickets.css';

const kinds = { customer: 'مرفقات الزبون', before: 'قبل الصيانة', after: 'بعد الصيانة', work: 'أثناء العمل' };
const texts = {
  cause: 'سبب العطل',
  solution: 'الحل',
  actions: 'الإجراءات المتخذة',
  otherParts: 'قطع غيار إضافية وكمياتها',
};
const labels = {
  ...texts,
  status: 'الحالة',
  priority: 'الأولوية',
  assignees: 'الفريق',
  visit: 'الزيارة',
  cost: 'الكلفة',
  stock: 'حركات المخزن',
  expense: 'الصرف',
  task: 'المهمة',
  count: 'العدد',
  kind: 'فئة المرفق',
  project: 'المشروع',
  rating: 'التقييم',
  feedback: 'تعليق الزبون',
  dueAt: 'المهلة',
  warranty: 'الضمان',
};
const toOptions = (items, format) => Object.fromEntries(items.map((item) => [item._id, format(item)]));
const part = (p) => [p.material?.name, p.quantity, p.material?.unit].join(' ');
const toLocal = (iso) => (iso ? new Date(Date.parse(iso) + 10800000).toISOString().slice(0, 16) : '');
function changesText(k, v) {
  if (v == null) return '—';
  if (['visit', 'dueAt', 'warranty'].includes(k)) return date(v);
  if (Array.isArray(v)) return v.join('، ') || '—';
  return { status: states, priority: priorities, kind: kinds }[k]?.[v] || String(v);
}
function Checks({ name, title, items, selected }) {
  return (
    <div>
      <strong>{title}</strong>
      <div className="mnt-list">
        {!Object.keys(items).length && <small>لا توجد سجلات متاحة</small>}
        {Object.entries(items).map(([id, text]) => (
          <label key={id} className="mnt-check">
            <input type="checkbox" name={name} value={id} defaultChecked={selected.includes(id)} />
            {text}
          </label>
        ))}
      </div>
    </div>
  );
}
function Edit({ data, submit, busy }) {
  const { ticket: t, people, options, manager, engineer } = data;
  const allowed = manager
    ? Object.keys(states).filter((k) => !['NEW', 'REOPENED'].includes(k))
    : t.status === 'RESOLVED'
      ? []
      : ['WORKING', 'CUSTOMER', 'PARTS', ...(engineer ? ['VISIT', 'RESOLVED'] : [])];
  function save(e) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const body = { version: t.__v };
    for (const [key, value] of form) {
      if (['assignees', 'stock'].includes(key)) continue;
      if (key === 'visit') {
        if (value !== toLocal(t.visit))
          body.visit = value ? new Date(value + ':00+03:00').toISOString() : null;
      } else if (key === 'cost') {
        if (Number(value) !== t.cost) body.cost = Number(value);
      } else if (value !== (t[key]?._id || t[key] || '')) body[key] = value;
    }
    for (const key of ['assignees', 'stock']) {
      if (!manager || (key === 'stock' && !options.stock)) continue;
      const ids = form.getAll(key);
      if (
        ids.slice().sort().join() !==
        t[key]
          .map((a) => a._id)
          .sort()
          .join()
      )
        body[key] = ids;
    }
    submit('', body);
  }
  return (
    <form className="card section mnt-stack" onSubmit={save}>
      <h3>معالجة الطلب</h3>
      <div className="mnt-grid">
        <Select
          label="الحالة"
          name="status"
          items={Object.fromEntries([...new Set([t.status, ...allowed])].map((k) => [k, states[k]]))}
          defaultValue={t.status}
        />
        {manager && <Select label="الأولوية" name="priority" items={priorities} defaultValue={t.priority} />}
        {(manager || engineer) && (
          <label>
            الزيارة بتوقيت بغداد
            <input type="datetime-local" name="visit" defaultValue={toLocal(t.visit)} />
          </label>
        )}
      </div>
      {manager && (
        <Checks
          title="تعيين الموظفين"
          name="assignees"
          items={toOptions(people, (p) => p.fullName)}
          selected={t.assignees.map((a) => a._id)}
        />
      )}
      <div className="mnt-grid">
        {Object.entries(texts).map(([key, label]) => (
          <label key={key}>
            {label}
            <textarea maxLength={1500} name={key} defaultValue={t[key]} />
          </label>
        ))}
      </div>
      {manager && (
        <>
          <label>
            إجمالي كلفة الصيانة شاملاً القطع بالدينار العراقي
            <input name="cost" type="number" required min="0" max="1000000000000" defaultValue={t.cost} />
          </label>
          {!t.project && (
            <small>
              يربط المدير العام الجهاز بالمشروع من تفاصيل الجهاز في توثيق الشبكات لعرض مراجع المشروع.
            </small>
          )}
          {options.tasks && (
            <Select
              label="المهمة المرتبطة"
              name="task"
              empty="دون مهمة"
              defaultValue={t.task?._id || ''}
              items={toOptions(options.tasks, (a) =>
                [a.ticketNumber, a.title, a.status].filter(Boolean).join(' · '),
              )}
            />
          )}
          {options.expenses && (
            <Select
              label="مرجع الصرف المالي"
              name="expense"
              empty="دون مرجع"
              defaultValue={t.expense || ''}
              items={toOptions(options.expenses, (a) =>
                [a.requestNo, a.approvedAmount ?? a.amount, a.currency, a.status].join(' · '),
              )}
            />
          )}
          {options.stock && (
            <Checks
              title="قطع الغيار المصروفة من المخزن للمشروع"
              name="stock"
              items={toOptions(options.stock, (a) => part(a) + ' · ' + date(a.performedAt))}
              selected={t.stock.map((a) => a._id)}
            />
          )}
          <div className="mnt-actions">
            {options.tasks && (
              <a href={t.task ? '/tasks?ticket=' + t.task._id : '/tasks'} target="_blank" rel="noreferrer">
                المهام
              </a>
            )}
            {options.stock && (
              <a
                href={'/materials?action=request&projectId=' + t.project._id}
                target="_blank"
                rel="noreferrer"
              >
                طلب مواد من المخزن
              </a>
            )}
            {options.expenses && (
              <a href="/financial-disbursements" target="_blank" rel="noreferrer">
                الصرف المالي
              </a>
            )}
          </div>
          <label>
            تعليق يظهر للزبون
            <textarea name="comment" maxLength={1000} />
          </label>
        </>
      )}
      <label>
        ملاحظة داخلية للفريق فقط
        <textarea name="note" maxLength={2000} />
      </label>
      <small>
        يتطلب الإغلاق تسجيل سبب العطل والحل والإجراءات. يتطلب الإلغاء ذكر السبب في الملاحظة الداخلية.
      </small>
      <button disabled={busy} className="btn btn-primary">
        حفظ التغييرات
      </button>
    </form>
  );
}
function Media({ t, url, submit, busy, locked, fail }) {
  return (
    <section className="card section mnt-stack">
      <h3>المرفقات وصور الصيانة</h3>
      <div className="mnt-grid">
        {t.files.map((f) => {
          const path = url + '/files/' + f._id;
          const ext = f.mime === 'image/jpeg' ? 'jpg' : f.mime === 'video/mp4' ? 'mp4' : 'mov';
          return (
            <div key={f._id}>
              {ext === 'jpg' && (
                <img loading="lazy" alt={kinds[f.kind]} className="mnt-thumb" src={getApiUrl() + path} />
              )}
              <button
                className="btn btn-soft"
                onClick={() =>
                  download(path, t.number + '-' + f._id + '.' + ext).catch((e) => fail(e.message))
                }
              >
                {kinds[f.kind]} · تحميل {ext.toUpperCase()}
              </button>
            </div>
          );
        })}
      </div>
      {!locked && (
        <form
          className="mnt-actions"
          onSubmit={(e) => {
            e.preventDefault();
            submit('/media', new FormData(e.currentTarget));
          }}
        >
          <Select
            label="المرحلة"
            name="kind"
            items={{ before: kinds.before, after: kinds.after, work: kinds.work }}
          />
          <label>
            حتى ٤ ملفات، ١٢ ميغابايت لكل ملف
            <input
              type="file"
              name="media"
              multiple
              required
              accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime"
            />
          </label>
          <button className="btn btn-soft" disabled={busy}>
            رفع المرفقات
          </button>
        </form>
      )}
    </section>
  );
}
export default function Detail() {
  const { id } = useParams();
  const [data, setData] = useState(),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [msg, setMsg] = useState('');
  const [revision, setRevision] = useState(0);
  const url = base + '/' + id;
  async function load() {
    setData(await api.get(url));
  }
  useEffect(() => {
    load().catch((e) => setError(e.message));
  }, [url]);
  async function submit(suffix, body) {
    setBusy(true);
    setError('');
    setMsg('');
    try {
      await api.post(url + suffix, body);
      await load();
      if (!suffix) setRevision((v) => v + 1);
      setMsg('تم الحفظ');
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  const t = data?.ticket;
  const locked = t && ['CLOSED', 'CANCELLED'].includes(t.status);
  const summary = t && {
    العميل: t.customer?.name,
    'مقدم الطلب': t.requester,
    الهاتف: (
      <a dir="ltr" href={'tel:' + t.phone}>
        {t.phone}
      </a>
    ),
    'وقت التواصل': t.contactTime,
    المشروع: t.project?.name || 'غير مرتبط',
    الموقع: [t.branch?.city, t.branch?.name, t.branch?.address, t.device?.physicalLocation]
      .filter(Boolean)
      .join(' · '),
    الجهاز: [t.device?.name, types[t.deviceType], t.device?.model].filter(Boolean).join(' · '),
    الضمان: t.device?.warrantyUntil
      ? (day(t.device.warrantyUntil) >= day(Date.now()) ? 'ساري حتى ' : 'انتهى في ') +
        day(t.device.warrantyUntil)
      : 'غير مسجّل',
    الفريق: t.assignees.map((a) => a.fullName).join('، '),
    الزيارة: date(t.visit),
    'مدة الاستجابة': duration(minutes(t, 'respondedAt')),
    'مدة الإنجاز': duration(minutes(t, 'completedAt')),
    المهلة: date(t.dueAt),
    الكلفة: t.cost.toLocaleString() + ' د.ع',
    'قطع الغيار': [...t.stock.map(part), t.otherParts].filter(Boolean).join('، '),
    المهمة: t.task && [t.task.ticketNumber, t.task.status].join(' · '),
    التقييم: t.rating && t.rating + ' / 5 ' + (t.feedback || ''),
  };
  return (
    <main className="mnt mnt-stack" dir="rtl">
      <div className="mnt-actions">
        <a className="btn btn-soft" href={page}>
          طلبات الصيانة
        </a>
        {t && (
          <>
            <h2 dir="ltr">{t.number}</h2>
            <span className="mnt-pill">
              {states[t.status]} · {priorities[t.priority]}
            </span>
            {isLate(t) && <span className="late">متأخرة</span>}
          </>
        )}
      </div>
      {!t && !error && <p>جارٍ التحميل…</p>}
      {t && (
        <>
          <section className="card section mnt-stack">
            <h3>{t.issue}</h3>
            <p>{t.description}</p>
            <div className="mnt-grid">
              {Object.entries(summary).map(([k, v]) => (
                <div key={k}>
                  <small>{k}</small>
                  <p>{v || '—'}</p>
                </div>
              ))}
            </div>
            {locked &&
              Object.entries(texts).map(([k, label]) => (
                <div key={k}>
                  <small>{label}</small>
                  <p>{t[k] || '—'}</p>
                </div>
              ))}
          </section>
          <Media key={t.files.length} {...{ t, url, submit, busy, locked }} fail={setError} />
          {!locked && <Edit key={revision} {...{ data, submit, busy }} />}
        </>
      )}
      {error && <p role="alert">{error}</p>}
      {msg && <p role="status">{msg}</p>}
      {t && (
        <>
          <section className="card section mnt-stack">
            <h3>سجل الجهاز وتقارير الإغلاق</h3>
            <History list={data.list} onError={setError} />
          </section>
          <section className="card section">
            <h3>التسلسل الزمني</h3>
            {t.events
              .slice()
              .reverse()
              .map((e) => (
                <article key={e._id} className="mnt-event">
                  <strong>
                    {e.action} · {e.name}
                  </strong>{' '}
                  <small>{date(e.at)}</small>
                  {e.note && <p>داخلي · {e.note}</p>}
                  {e.comment && <p>للزبون · {e.comment}</p>}
                  {Object.entries(e.changes || {}).map(([k, v]) => (
                    <p key={k}>
                      {labels[k] || k} · {changesText(k, v)}
                    </p>
                  ))}
                </article>
              ))}
          </section>
        </>
      )}
    </main>
  );
}
