import { useId } from 'react';
import { useI18n } from '../lib/i18n.jsx';

export function Question({ label, help, error, optional, children, as = 'fieldset' }) {
  const { t } = useI18n();
  const Tag = as;
  return (
    <Tag className="survey-question mb-8">
      {as === 'fieldset'
        ? <legend className="mb-1 text-lg font-bold text-ink">{label}{optional && <span className="ml-2 text-sm font-normal text-ink-soft">({t('optional')})</span>}</legend>
        : <p className="mb-1 text-lg font-bold text-ink">{label}</p>}
      {help && <p className="mb-3 text-sm text-ink-soft">{help}</p>}
      {!help && <div className="mb-3" />}
      {children}
      {error && <p className="mt-2 text-sm font-bold text-danger" role="alert">{error}</p>}
    </Tag>
  );
}

/** Single choice as full-width tap rows (min 48px). */
export function ChoiceList({ name, options, value, onChange, columns = 1 }) {
  const { L } = useI18n();
  return (
    <div className={`grid gap-2 ${columns === 2 ? 'sm:grid-cols-2' : ''}`}>
      {options.map((o) => {
        const checked = value === o.key;
        return (
          <label key={o.key} className={`flex min-h-tap cursor-pointer items-center gap-3 rounded-lg border-2 bg-white px-4 py-2.5 ${checked ? 'border-sky bg-sky-light' : 'border-line hover:border-sky/60'} focus-within:ring-2 focus-within:ring-sky`}>
            <input type="radio" name={name} value={o.key} checked={checked} onChange={() => onChange(o.key)} className="h-5 w-5 accent-sky" />
            <span>{L(o)}</span>
          </label>
        );
      })}
    </div>
  );
}

/** Multi-select with a hard maximum: unselected options are disabled once the limit is reached. */
export function MultiChoice({ options, value = [], onChange, max, instruction }) {
  const { L, t } = useI18n();
  const full = value.length >= max;
  const toggle = (key) => onChange(value.includes(key) ? value.filter((k) => k !== key) : full ? value : [...value, key]);
  return (
    <div>
      <p className={`mb-2 text-sm font-bold ${full ? 'text-gold-dark' : 'text-sky'}`} aria-live="polite">
        {full ? t('limitReached', { n: max }) : instruction || t('selectUpTo', { n: max })} · {value.length}/{max}
      </p>
      <div className="grid gap-2">
        {options.map((o) => {
          const checked = value.includes(o.key);
          const disabled = !checked && full;
          return (
            <label key={o.key} className={`flex min-h-tap items-center gap-3 rounded-lg border-2 px-4 py-2.5 ${checked ? 'border-sky bg-sky-light' : disabled ? 'cursor-not-allowed border-line bg-slate-50 text-slate-400' : 'cursor-pointer border-line bg-white hover:border-sky/60'} focus-within:ring-2 focus-within:ring-sky`}>
              <input type="checkbox" checked={checked} disabled={disabled} onChange={() => toggle(o.key)} className="h-5 w-5 accent-sky" />
              <span>{L(o)}</span>
            </label>
          );
        })}
      </div>
    </div>
  );
}

/** A statement rated on a scale shown as a row of large segments. */
export function ScaleRow({ statement, scale, value, onChange }) {
  const { L } = useI18n();
  const id = useId();
  return (
    <div className="mb-4 rounded-lg border border-line bg-white p-3" role="radiogroup" aria-labelledby={id}>
      <p id={id} className="mb-2 font-bold">{L(statement)}</p>
      <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${scale.length}, minmax(0, 1fr))` }}>
        {scale.map((s) => {
          const active = value === s.key;
          return (
            <button key={s.key} type="button" role="radio" aria-checked={active} onClick={() => onChange(s.key)}
              className={`grid min-h-[56px] min-w-0 content-start justify-items-center gap-1 rounded-lg border-2 px-1 py-2 text-center text-xs leading-tight sm:text-sm ${active ? 'border-sky bg-sky text-white' : 'border-line bg-white hover:border-sky/60'}`}>
              {typeof s.key === 'number' && scale.length === 5 && <span className="text-base font-bold leading-5 tabular-nums">{s.key}</span>}
              <span className="min-w-0 [overflow-wrap:anywhere]">{L(s)}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function TextArea({ value, onChange, max, label, rows = 3, disabled = false }) {
  const { t } = useI18n();
  const id = useId();
  return (
    <div>
      {label && <label htmlFor={id} className="mb-1 block font-bold">{label}</label>}
      <textarea id={id} disabled={disabled} rows={rows} maxLength={max} value={value || ''} onChange={(e) => onChange(e.target.value)}
        className="w-full rounded-lg border-2 border-line bg-white p-3 text-base focus:border-sky focus:outline-none" />
      <p className="text-right text-xs text-ink-soft">{t('charsLeft', { n: max - (value || '').length })}</p>
    </div>
  );
}

export function StepProgress({ step, total, title }) {
  const { t } = useI18n();
  return (
    <div className="step-progress mb-6">
      <div className="flex items-baseline justify-between">
        <p className="text-sm font-bold text-teal">{t('step', { n: step, total })}</p>
        <p className="text-sm text-ink-soft">{Math.round(((step - 1) / total) * 100)}%</p>
      </div>
      <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-teal-light" role="progressbar" aria-valuemin={1} aria-valuemax={total} aria-valuenow={step}>
        <div className="h-full rounded-full bg-teal transition-[width] duration-300" style={{ width: `${(step / total) * 100}%` }} />
      </div>
      <h2 className="mt-4 text-2xl font-bold text-teal">{title}</h2>
    </div>
  );
}

export function Button({ variant = 'primary', className = '', ...props }) {
  const styles = {
    primary: 'bg-coastal text-white hover:bg-coastal-dark',
    secondary: 'border-2 border-coastal bg-white text-coastal hover:bg-coastal-light',
    gold: 'bg-gold text-white hover:bg-gold-dark',
    danger: 'bg-danger text-white',
  };
  return <button type="button" className={`action-button min-h-tap rounded-lg px-5 font-bold disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky ${styles[variant]} ${className}`} {...props} />;
}
