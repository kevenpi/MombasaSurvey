import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useI18n } from '../lib/i18n.jsx';
import { api, session } from '../lib/api.js';
import { Button } from '../components/Fields.jsx';

export const homeFor = (role) => (role === 'county_admin' ? '/admin' : role === 'schmt_inspector' ? '/inspector' : '/inspector/flags');

export default function Login() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [form, setForm] = useState({ username: '', password: '' });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { token, user } = await api('/auth/login', { method: 'POST', body: form });
      session.save(token, user);
      const next = params.get('next');
      const internalPage = /^\/(admin|inspector)(\/[a-zA-Z0-9_-]+)*$/.test(next);
      navigate(internalPage ? next : homeFor(user.role), { replace: true });
    } catch (err) {
      setError(err.message);
    } finally { setBusy(false); }
  }

  return (
    <section className="entry-panel mx-auto max-w-md">
      <h1 className="mb-6 text-3xl font-bold text-coastal">{t('signIn')}</h1>
      <form onSubmit={submit} className="entry-fields">
        <label htmlFor="u" className="mb-1 block font-bold">{t('username')}</label>
        <input id="u" autoComplete="username" autoCapitalize="none" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })}
          className="mb-4 min-h-tap w-full rounded-lg border-2 border-line px-3 focus:border-sky focus:outline-none" />
        <label htmlFor="p" className="mb-1 block font-bold">{t('password')}</label>
        <input id="p" type="password" autoComplete="current-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })}
          className="mb-4 min-h-tap w-full rounded-lg border-2 border-line px-3 focus:border-sky focus:outline-none" />
        {error && <p role="alert" className="mb-4 rounded-lg bg-red-50 p-3 font-bold text-danger">{error}</p>}
        <Button type="submit" className="w-full" disabled={busy}>{busy ? '…' : t('signIn')}</Button>
      </form>
    </section>
  );
}
