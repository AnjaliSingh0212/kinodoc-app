import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { VStack } from '@astryxdesign/core/Stack';
import { ArrowLeft } from '@phosphor-icons/react';
import { ApiError } from '../../api/client';
import { SyntheticDemoBanner } from '../../components/SyntheticDemoBanner';
import { useAuth } from '../../context/authState';

const LANGUAGE_PILLS: Array<{ value: 'en' | 'hi' | 'mr'; label: string }> = [
  { value: 'en', label: 'English' },
  { value: 'hi', label: 'Hindi' },
  { value: 'mr', label: 'Marathi' },
];

export function RegisterPage() {
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [language, setLanguage] = useState<'en' | 'hi' | 'mr'>('en');
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const { register } = useAuth();
  const navigate = useNavigate();

  async function submitForm() {
    setError(null);
    setIsSubmitting(true);
    try {
      await register({
        email,
        password,
        full_name: fullName || undefined,
        phone: phone || undefined,
        preferred_language: language,
        accepted_terms: acceptedTerms,
      });
      navigate('/citizen/profile', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Registration failed.');
    } finally {
      setIsSubmitting(false);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    void submitForm();
  }

  return (
    <VStack gap={0} minHeight="100dvh">
      <SyntheticDemoBanner />

      <div className="kd-auth-stage">
        <div className="kd-auth-glass-card kd-auth-glass-card--wide">
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: 18,
            }}
          >
            <Link
              to="/"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                fontSize: 12.5,
                fontWeight: 600,
                color: '#475569',
                textDecoration: 'none',
              }}
            >
              <ArrowLeft size={14} weight="light" />
              <span>Home</span>
            </Link>

            <Link
              to="/login"
              style={{ fontSize: 12.5, fontWeight: 600, color: '#0052ff', textDecoration: 'none' }}
            >
              Sign in instead →
            </Link>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
            <div className="kd-auth-logo-orb" aria-hidden="true">
              <img src="/kinodoc-logo.png" alt="" width={30} height={30} className="kd-brand-logo-img" />
            </div>
            <h2
              style={{
                margin: 0,
                fontSize: 22,
                fontWeight: 600,
                letterSpacing: '-0.02em',
                color: '#0f172a',
                textAlign: 'center',
              }}
            >
              Create Citizen Locker
            </h2>
            <p
              style={{
                margin: '0 0 18px',
                fontSize: 13,
                color: '#475569',
                textAlign: 'center',
              }}
            >
              Build one reusable digital profile and verified document locker
            </p>
          </div>

          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 13 }}>
            <div>
              <label htmlFor="kd-reg-name" className="kd-auth-field-label">
                Full name <span style={{ color: '#64748b', fontWeight: 400 }}>(Optional)</span>
              </label>
              <input
                id="kd-reg-name"
                type="text"
                placeholder="e.g. Asha Deshmukh"
                value={fullName}
                className="kd-auth-input"
                onChange={(e) => setFullName(e.target.value)}
              />
            </div>

            <div>
              <label htmlFor="kd-reg-email" className="kd-auth-field-label">
                Email address <span style={{ color: '#0052ff' }}>*</span>
              </label>
              <input
                id="kd-reg-email"
                type="email"
                required
                placeholder="citizen@demo.kinodoc.in"
                value={email}
                className="kd-auth-input"
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 12 }}>
              <div>
                <label htmlFor="kd-reg-phone" className="kd-auth-field-label">
                  Mobile number <span style={{ color: '#64748b', fontWeight: 400 }}>(Optional)</span>
                </label>
                <input
                  id="kd-reg-phone"
                  type="tel"
                  placeholder="+9198..."
                  value={phone}
                  className="kd-auth-input"
                  onChange={(e) => setPhone(e.target.value)}
                />
              </div>

              <div>
                <label htmlFor="kd-reg-pass" className="kd-auth-field-label">
                  Password (min 8 chars) <span style={{ color: '#0052ff' }}>*</span>
                </label>
                <input
                  id="kd-reg-pass"
                  type="password"
                  required
                  minLength={8}
                  placeholder="••••••••"
                  value={password}
                  className="kd-auth-input"
                  onChange={(e) => setPassword(e.target.value)}
                />
              </div>
            </div>

            <div>
              <span className="kd-auth-field-label">Preferred assistant language</span>
              <div
                className="kd-segmented-group"
                role="radiogroup"
                aria-label="Preferred language"
              >
                {LANGUAGE_PILLS.map((opt) => {
                  const active = language === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      className={`kd-segmented-btn ${active ? 'kd-segmented-btn--active' : ''}`}
                      onClick={() => setLanguage(opt.value)}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <label
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: 10,
                padding: '10px 12px',
                borderRadius: 12,
                backgroundColor: '#f8fafc',
                border: '1px solid rgba(15, 23, 42, 0.09)',
                cursor: 'pointer',
                fontSize: 12.5,
                lineHeight: 1.4,
                color: '#334155',
              }}
            >
              <input
                type="checkbox"
                checked={acceptedTerms}
                onChange={(e) => setAcceptedTerms(e.target.checked)}
                required
                style={{ marginTop: 2, accentColor: '#0052ff' }}
              />
              <span>
                I accept the terms of use and document sharing consent{' '}
                <span style={{ color: '#64748b' }}>
                  (enables secure prefill and guided verification setup).
                </span>
              </span>
            </label>

            {error ? (
              <div
                role="alert"
                style={{
                  padding: '9px 12px',
                  borderRadius: 10,
                  backgroundColor: '#fff1f2',
                  border: '1px solid #fecdd3',
                  color: '#be123c',
                  fontSize: 12.5,
                }}
              >
                {error}
              </div>
            ) : null}

            <button
              type="submit"
              disabled={!email.trim() || password.length < 8 || !acceptedTerms || isSubmitting}
              className="kd-auth-submit-btn"
            >
              {isSubmitting ? 'Creating...' : 'Create Account'}
            </button>
          </form>
        </div>
      </div>
    </VStack>
  );
}
