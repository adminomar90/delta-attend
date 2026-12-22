'use client';

import { useState } from 'react';
import { api } from '../../lib/api';
import { base, History, Select } from './ticketUi';
import './tickets.css';

export default function DeviceMaintenance({ deviceId }) {
  const [data, setData] = useState();
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const url = base + '/devices/' + deviceId;
  async function load(e) {
    e?.preventDefault();
    setBusy(true);
    setMsg('');
    try {
      if (e) await api.post(url, Object.fromEntries(new FormData(e.currentTarget)));
      setData(await api.get(url));
      if (e) setMsg('تم الحفظ. يُستخدم المشروع للطلبات الجديدة وغير المرتبطة.');
    } catch (err) {
      setMsg(err.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <details
      className="mnt section"
      onToggle={(e) => {
        if (e.currentTarget.open && !data) load();
      }}
    >
      <summary style={{ cursor: 'pointer', fontWeight: 700 }}>سجل الصيانة وربط المشروع والضمان</summary>
      {msg && <p role="status">{msg}</p>}
      {busy && <p>جارٍ التحميل…</p>}
      {data?.device && (
        <form className="mnt-stack" onSubmit={load}>
          <Select
            label="المشروع"
            name="project"
            empty="غير مرتبط"
            defaultValue={data.device.maintenanceProject || ''}
            items={Object.fromEntries(
              data.projects.map((p) => [p._id, [p.code, p.name].filter(Boolean).join(' · ')]),
            )}
          />
          <label>
            الضمان حتى
            <input type="date" name="warranty" defaultValue={data.device.warrantyUntil?.slice(0, 10)} />
          </label>
          <button disabled={busy} className="btn btn-primary">
            حفظ الربط
          </button>
        </form>
      )}
      {data && <History list={data.list} onError={setMsg} />}
    </details>
  );
}
