import { useRef, useState } from 'react';
import { useI18n } from '../lib/i18n.jsx';

export default function FacilityPicker({ facilities, value, onChange }) {
  const { t } = useI18n();
  const [query, setQuery] = useState('');
  const picker = useRef(null);
  const input = useRef(null);
  const selected = facilities.find(f => f.id === value);
  const term = query.trim().toLocaleLowerCase();
  const matches = facilities.filter(f => (f.name + ' ' + f.subCounty).toLocaleLowerCase().includes(term));

  function close() {
    picker.current.open = false;
    picker.current.querySelector('summary').focus();
  }

  return (
    <details ref={picker} className="facility-picker rounded-lg border border-line bg-white"
      onToggle={e => { if (e.currentTarget.open) input.current.focus(); else setQuery(''); }}
      onKeyDown={e => { if (e.key === 'Escape' && picker.current.open) close(); }}>
      <summary className="min-h-tap cursor-pointer px-3 py-3">{selected ? selected.name + ' (' + selected.subCounty + ')' : t('chooseFacility')}</summary>
      <div className="border-t border-line p-2">
        <input ref={input} type="search" aria-label={t('searchFacility')} placeholder={t('searchFacility')}
          className="min-h-tap w-full rounded-lg border border-line bg-white px-3" value={query} onChange={e => setQuery(e.target.value)} />
        <ul className="mt-1 max-h-60 overflow-y-auto">
          {matches.map(f => <li key={f.id}><button type="button" aria-pressed={f.id === value}
            className="min-h-tap w-full rounded-md px-3 py-2 text-center hover:bg-surface aria-pressed:bg-coastal-light"
            onClick={() => { onChange(f); close(); }}>{f.name} ({f.subCounty})</button></li>)}
        </ul>
        {!matches.length && <p role="status" className="p-3 text-ink-soft">{t('noFacilityMatches')}</p>}
      </div>
    </details>
  );
}
