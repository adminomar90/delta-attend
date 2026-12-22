import PublicMaintenance from '../../components/maintenance/PublicMaintenance';
import '../verify-employee/[token]/verification.css';

export const metadata = {
  title: 'متابعة طلب الصيانة',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export default function Page() {
  return (
    <main dir="rtl" className="digital-id-page">
      <article className="digital-id">
        <img
          className="digital-id-brand"
          src="/brand/employee-badge-header.png"
          alt="Delta Plus"
          width="638"
          height="239"
        />
        <div className="digital-id-body">
          <h1>متابعة طلب صيانة</h1>
          <PublicMaintenance />
        </div>
      </article>
    </main>
  );
}
