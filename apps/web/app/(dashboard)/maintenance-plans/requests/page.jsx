'use client';

import { useEffect, useState } from 'react';
import { api } from '../../../../lib/api';
import { states, priorities, types, isLate } from '../../../../../../shared/maintenance.mjs';
import {
  base,
  page,
  date,
  day,
  minutes,
  duration,
  Select,
} from '../../../../components/maintenance/ticketUi';
import '../../../../components/maintenance/tickets.css';

function Kpis({ values }) {
  return (
    <div className="mnt-grid">
      {Object.entries(values).map(([name, value]) => (
        <article key={name} className="card section">
          <small>{name}</small>
          <div className="mnt-kpi">{value}</div>
        </article>
      ))}
    </div>
  );
}
function options(values) {
  return Object.fromEntries(values.filter(Boolean).map((item) => [item._id, item.fullName || item.name]));
}
const done = (t) => ['RESOLVED', 'CLOSED'].includes(t.status);
const people = (t) => t.assignees.map((a) => a.fullName).join('، ') || 'غير معيّن';
const avg = (values) => (values.length ? values.reduce((s, v) => s + v, 0) / values.length : null);
const rate = (list) => (list.length ? Math.round((list.filter(done).length * 100) / list.length) + '%' : '—');
function Analytics({ rows }) {
  const staff = options(rows.flatMap((t) => t.assignees));
  const faults = new Map();
  for (const t of rows) {
    const key = [t.device?._id || t.number, t.issue].join('/');
    const entry = faults.get(key) || { t, count: 0 };
    entry.count++;
    faults.set(key, entry);
  }
  const score = avg(rows.map((t) => t.rating).filter(Boolean));
  const mean = (list, key) => duration(avg(list.map((t) => minutes(t, key)).filter((v) => v != null)));
  return (
    <>
      <Kpis
        values={{
          'نسبة الإنجاز': rate(rows),
          'رضا العملاء من ٥': score?.toFixed(2) || '—',
          'إجمالي الكلفة · د.ع': rows.reduce((s, t) => s + t.cost, 0).toLocaleString('en-US'),
          'متوسط الإنجاز': mean(rows, 'completedAt'),
        }}
      />
      <section className="card section mnt-scroll">
        <h3>أداء الفريق</h3>
        <small>
          تُحتسب التذكرة لكل موظف مشارك بحسب الفريق الحالي ومدة آخر دورة معالجة، وتشمل النسبة كل الطلبات
          المفلترة.
        </small>
        <table>
          <thead>
            <tr>
              {[
                'الموظف',
                'المسندة',
                'الإنجاز',
                'متوسط الرد',
                'متوسط الإنجاز',
                'المتأخرة حالياً',
                'التقييم',
              ].map((s) => (
                <th key={s}>{s}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Object.entries(staff).map(([id, name]) => {
              const list = rows.filter((t) => t.assignees.some((a) => a._id === id));
              return (
                <tr key={id}>
                  <td>{name}</td>
                  <td>{list.length}</td>
                  <td>{rate(list)}</td>
                  <td>{mean(list, 'respondedAt')}</td>
                  <td>{mean(list, 'completedAt')}</td>
                  <td>{list.filter((t) => isLate(t)).length}</td>
                  <td>{avg(list.map((t) => t.rating).filter(Boolean))?.toFixed(1) || '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
      <section className="card section">
        <h3>الأعطال المتكررة على الجهاز نفسه</h3>
        {![...faults.values()].some((f) => f.count > 1) && <p>لا يوجد تكرار ضمن النتائج.</p>}
        {[...faults.values()]
          .filter((f) => f.count > 1)
          .sort((a, b) => b.count - a.count)
          .map(({ t, count }) => (
            <p key={t._id}>
              {t.customer?.name} · {t.device?.name} · {t.issue} × {count}
            </p>
          ))}
      </section>
      <section className="card section">
        <h3>الطلبات المتأخرة</h3>
        {rows
          .filter((t) => isLate(t))
          .map((t) => (
            <p key={t._id}>
              <a href={page + '/' + t._id}>{t.number}</a> · {people(t)} · {date(t.dueAt)}
            </p>
          ))}
      </section>
    </>
  );
}
function Policy({ hours, refresh }) {
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="card section mnt-stack"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setMsg('');
        const data = new FormData(e.currentTarget);
        const values = Object.fromEntries(
          Object.keys(priorities).map((k) => [k, data.getAll(k).map(Number)]),
        );
        try {
          await api.post(base + '/policy', { hours: values });
          await refresh();
          setMsg('تم تحديث المهل');
        } catch (e) {
          setMsg(e.message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <h3>مهل الخدمة والتصعيد التلقائي</h3>
      <p>
        بالساعات من بدء الطلب أو إعادة فتحه، وتُطبّق على الطلبات المفتوحة والجديدة. يُبلّغ الفريق والإدارة عند
        تجاوز كل مهلة.
      </p>
      {Object.entries(priorities).map(([k, label]) => (
        <div key={k} className="mnt-grid">
          <strong>{label}</strong>
          {['أول رد', 'الإنجاز'].map((text, i) => (
            <label key={text}>
              {text}
              <input type="number" name={k} required min="1" max="8760" defaultValue={hours[k][i]} />
            </label>
          ))}
        </div>
      ))}
      <button disabled={busy} className="btn btn-primary">
        حفظ المهل
      </button>
      <p role="status">{msg}</p>
    </form>
  );
}
export default function Requests() {
  const [data, setData] = useState(null),
    [error, setError] = useState(''),
    [mode, setMode] = useState('جدول');
  const [filters, setFilters] = useState({}),
    [limit, setLimit] = useState(50);
  async function load() {
    try {
      setData(await api.get(base));
      setError('');
    } catch (e) {
      setError(e.message);
    }
  }
  useEffect(() => {
    load();
    const timer = setInterval(load, 60000);
    return () => clearInterval(timer);
  }, []);
  const all = data?.tickets || [];
  const f = filters;
  const input = (key) => ({
    value: f[key] || '',
    onChange: (e) => {
      setLimit(50);
      setFilters({ ...f, [key]: e.target.value });
    },
  });
  const rows = all.filter(
    (t) =>
      (!f.status || f.status === t.status) &&
      (!f.priority || f.priority === t.priority) &&
      (!f.device || t.deviceType === f.device) &&
      (!f.project || f.project === t.project?._id) &&
      (!f.staff || t.assignees.some((a) => a._id === f.staff)) &&
      (!f.start || day(t.createdAt) >= f.start) &&
      (!f.end || day(t.createdAt) <= f.end) &&
      (!f.q ||
        [
          t.number,
          t.requester,
          t.issue,
          t.device?.name,
          t.customer?.name,
          t.branch?.name,
          t.project?.name,
          people(t),
        ]
          .join(' ')
          .toLowerCase()
          .includes(f.q.trim().toLowerCase())),
  );
  return (
    <main className="mnt mnt-stack" dir="rtl">
      <div className="mnt-actions">
        <a href="/maintenance-plans" className="btn btn-soft">
          الصيانة الدورية
        </a>
        {['جدول', 'Kanban', 'التقارير', ...(data?.admin ? ['مهل SLA'] : [])].map((m) => (
          <button
            key={m}
            className={'btn ' + (m === mode ? 'btn-primary' : 'btn-soft')}
            aria-pressed={m === mode}
            onClick={() => setMode(m)}
          >
            {m}
          </button>
        ))}
        <button className="btn btn-soft" onClick={load}>
          تحديث
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {!data && !error && <p>جارٍ التحميل…</p>}
      {data &&
        (mode === 'مهل SLA' ? (
          <Policy hours={data.hours} refresh={load} />
        ) : (
          <>
            <Kpis
              values={{
                'إجمالي الطلبات': rows.length,
                جديدة: rows.filter((t) => t.status === 'NEW').length,
                'تم الحل أو الإغلاق': rows.filter(done).length,
                متأخرة: rows.filter((t) => isLate(t)).length,
              }}
            />
            <section className="card section mnt-grid">
              <label>
                بحث
                <input type="search" placeholder="رقم الطلب، الزبون، الجهاز…" {...input('q')} />
              </label>
              <label>
                من تاريخ
                <input type="date" {...input('start')} />
              </label>
              <label>
                إلى تاريخ
                <input type="date" {...input('end')} />
              </label>
              <Select label="الحالة" empty="الكل" items={states} {...input('status')} />
              <Select label="الأولوية" empty="الكل" items={priorities} {...input('priority')} />
              <Select
                label="الموظف"
                empty="الكل"
                items={options(all.flatMap((t) => t.assignees))}
                {...input('staff')}
              />
              <Select
                label="المشروع"
                empty="الكل"
                items={options(all.map((t) => t.project))}
                {...input('project')}
              />
              <Select label="نوع الجهاز" empty="الكل" items={types} {...input('device')} />
              <button className="btn btn-soft" onClick={() => setFilters({})}>
                مسح الفلاتر
              </button>
            </section>
            {!rows.length && <p className="card section">لا توجد طلبات مطابقة.</p>}
            {mode === 'التقارير' ? (
              <Analytics rows={rows} />
            ) : mode === 'Kanban' ? (
              <div className="mnt-scroll mnt-board">
                {Object.entries(states).map(([k, label]) => {
                  const list = rows.filter((t) => t.status === k);
                  return (
                    <section key={k} className="mnt-column">
                      <strong>
                        {label} · {list.length}
                      </strong>
                      {list.map((t) => (
                        <a className="card mnt-item" key={t._id} href={page + '/' + t._id}>
                          <bdi>{t.number}</bdi>
                          <strong>{t.issue}</strong>
                          <span>
                            {t.customer?.name} · {t.device?.name}
                          </span>
                          <small>{people(t)}</small>
                          <span className={isLate(t) ? 'late' : 'mnt-pill'}>
                            {priorities[t.priority]} {isLate(t) && ' · متأخرة'}
                          </span>
                        </a>
                      ))}
                    </section>
                  );
                })}
              </div>
            ) : (
              <section className="card section mnt-scroll">
                <table>
                  <thead>
                    <tr>
                      {[
                        'رقم الطلب',
                        'التاريخ',
                        'العميل',
                        'الجهاز',
                        'المشكلة',
                        'الحالة',
                        'الأولوية',
                        'الموظف',
                        'المشروع',
                        'المهلة',
                      ].map((s) => (
                        <th key={s}>{s}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.slice(0, limit).map((t) => (
                      <tr key={t._id}>
                        <td>
                          <a href={page + '/' + t._id}>
                            <bdi>{t.number}</bdi>
                          </a>
                        </td>
                        <td>{date(t.createdAt)}</td>
                        <td>{t.customer?.name || t.requester}</td>
                        <td>{t.device?.name}</td>
                        <td>{t.issue}</td>
                        <td>
                          <span className="mnt-pill">{states[t.status]}</span>
                        </td>
                        <td>{priorities[t.priority]}</td>
                        <td>{people(t)}</td>
                        <td>{t.project?.name || 'غير مرتبط'}</td>
                        <td className={isLate(t) ? 'late' : ''}>
                          {isLate(t) && 'متأخرة · '}
                          {date(t.dueAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {limit < rows.length && (
                  <button className="btn btn-soft" onClick={() => setLimit(limit + 50)}>
                    عرض المزيد
                  </button>
                )}
              </section>
            )}
          </>
        ))}
    </main>
  );
}
