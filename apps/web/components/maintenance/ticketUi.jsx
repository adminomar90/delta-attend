'use client';

import { api } from '../../lib/api';

export const base = '/maintenance-tickets';
export const page = '/maintenance-plans/requests';
export const date = (d) =>
  d
    ? new Date(d).toLocaleString('ar-IQ', {
        timeZone: 'Asia/Baghdad',
        dateStyle: 'short',
        timeStyle: 'short',
      })
    : '—';
export const day = (d) => (d ? new Date(+new Date(d) + 10800000).toISOString().slice(0, 10) : '');
export const minutes = (t, key) =>
  t[key] ? Math.max(0, Math.round((new Date(t[key]) - new Date(t.cycleAt)) / 60000)) : null;
export function duration(value) {
  if (value == null) return '—';
  return Math.floor(value / 60) + ' س ' + Math.round(value % 60) + ' د';
}
export function Select({ label, items, empty, ...props }) {
  return (
    <label>
      {label}
      <select {...props}>
        {empty && <option value="">{empty}</option>}
        {Object.entries(items).map(([id, text]) => (
          <option value={id} key={id}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
}
export async function download(path, name) {
  const blob = await api.get(path);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
export function History({ list, onError }) {
  return (
    <div className="mnt-stack">
      {!list.length && <small>لا توجد طلبات سابقة متاحة</small>}
      {list.map((t) => (
        <div className="mnt-actions" key={t._id}>
          <a href={page + '/' + t._id}>
            <bdi>{t.number}</bdi> · {t.issue}
          </a>
          <small>{date(t.createdAt)}</small>
          {t.reports.map((r) => (
            <button
              key={r._id}
              className="btn btn-soft"
              type="button"
              onClick={() =>
                download(base + '/' + t._id + '/pdf/' + r._id, t.number + '.pdf').catch((e) =>
                  onError(e.message),
                )
              }
            >
              PDF · {date(r.at)}
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}
