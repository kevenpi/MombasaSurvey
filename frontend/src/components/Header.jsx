import { Link, useNavigate } from 'react-router-dom';
import Logo from './Logo.jsx';
import { useI18n } from '../lib/i18n.jsx';

export default function Header({ wide = false, showSignIn = false }) {
  const navigate = useNavigate();
  const { t, lang, setLang } = useI18n();
  return (
    <header className="county-header print:hidden">
      <div className={`mx-auto flex items-center gap-3 px-4 py-2.5 ${wide ? 'max-w-7xl' : 'max-w-5xl'}`}>
        <Link to="/" className="flex min-w-0 items-center gap-3 rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coastal">
          <Logo name="mombasa-county-logo" alt="Mombasa County Sub County Administration seal" className="h-10 w-10 shrink-0 rounded-full object-contain" />
          <span className="county-wordmark"><strong>{t('countyName')}</strong><small>{t('departmentName')}</small></span>
        </Link>
        <div className="ml-auto flex shrink-0 items-center gap-2">
          {showSignIn && (
            <select className="header-language-select" aria-label="Language / Lugha" value={lang} onChange={e => setLang(e.target.value)}>
              <option value="en">EN</option>
              <option value="sw">SW</option>
            </select>
          )}
          <div role="group" aria-label="Language / Lugha" className="flex overflow-hidden rounded-full border border-line text-sm font-bold">
            {['en', 'sw'].map((l) => (
              <button key={l} type="button" onClick={() => setLang(l)} aria-pressed={lang === l}
                className={`min-h-[44px] min-w-[44px] px-2 ${lang === l ? 'bg-coastal-light text-coastal' : 'bg-white text-ink-soft hover:bg-surface'}`}>
                {l.toUpperCase()}
              </button>
            ))}
          </div>
          {showSignIn && (
            <button type="button" className="admin-sign-in" onClick={() => navigate('/login')}>
              {t('adminSignIn')}
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
