import { Link } from 'react-router-dom';
import { useI18n } from '../lib/i18n.jsx';

export default function Home() {
  const { t } = useI18n();
  const entries = [
    { to: '/survey', title: t('staffCard'), detail: t('staffCardSub') },
    { to: '/patient-feedback?facility_id=1', title: t('patientCard'), detail: t('patientCardSub') },
  ];

  return (
    <section className="service-home">
      <div className="home-intro">
        <h1>{t('homeTitle')}</h1>
        <p><span>{t('homeIntro')}</span><span>{t('surveyPrivacy')}</span></p>
      </div>
      <nav className="service-links" aria-label={t('homeTitle')}>
        {entries.map(({ to, title, detail }) => (
          <Link className="service-link" key={to} to={to}>
            <span><strong>{title}</strong><small>{detail}</small></span>
            <span aria-hidden="true" className="service-arrow">→</span>
          </Link>
        ))}
      </nav>
    </section>
  );
}
