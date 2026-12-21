import DeviceVerification from './DeviceVerification';
import '../../verify-employee/[token]/verification.css';

export const metadata = {
  title: 'أجهزة دلتا بلص',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export default async function Page({ params }) {
  const { token } = await params;
  return <DeviceVerification key={token} token={token} />;
}
