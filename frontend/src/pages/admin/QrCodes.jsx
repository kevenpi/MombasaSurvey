import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { loadFacilities } from '../../lib/api.js';
import { Button } from '../../components/Fields.jsx';
import Logo from '../../components/Logo.jsx';
import { PageTitle } from './shared.jsx';

function Poster({ facility }) {
  const [src, setSrc] = useState(null);
  const url = `${window.location.origin}/patient-feedback?facility_id=${facility.id}`;
  useEffect(() => { QRCode.toDataURL(url, { width: 360, margin: 1, color: { dark: '#333e37' } }).then(setSrc); }, [url]);
  return (
    <div className="break-inside-avoid rounded-xl border-2 border-coastal bg-white p-4 text-center print:mb-6 print:rounded-none">
      <div className="mb-2 flex items-center justify-center gap-2">
        <Logo name="mombasa-county-logo" alt="" className="h-8 w-7" />
        <p className="text-sm font-bold text-coastal">Mombasa County Department of Health</p>
      </div>
      <p className="text-lg font-bold">How was your visit today?</p>
      <p className="mb-2 text-sm text-ink-soft">Ziara yako leo ilikuwaje? Scan · Changanua</p>
      {src && <img src={src} alt={`QR code for ${facility.name} patient feedback`} className="mx-auto h-44 w-44" />}
      <p className="mt-2 font-bold">{facility.name}</p>
      <p className="break-all text-xs text-ink-soft">{url}</p>
    </div>
  );
}

export default function QrCodes() {
  const [facilities, setFacilities] = useState([]);
  useEffect(() => { loadFacilities().then(setFacilities); }, []);
  return (
    <section>
      <PageTitle actions={<Button onClick={() => window.print()}>Print posters</Button>}>Patient QR codes</PageTitle>
      <p className="mb-4 text-ink-soft print:hidden">One poster per facility. Each code opens the 20-second exit survey already linked to that facility.</p>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 print:grid-cols-2">
        {facilities.map((f) => <Poster key={f.id} facility={f} />)}
      </div>
    </section>
  );
}
