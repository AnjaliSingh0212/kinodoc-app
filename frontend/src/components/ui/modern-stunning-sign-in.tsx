import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft } from '@phosphor-icons/react';

export interface DemoAccountOption {
  roleLabel: string;
  name: string;
  email: string;
  password: string;
}

export interface SignIn1Props {
  initialEmail?: string;
  error?: string | null;
  isSubmitting?: boolean;
  demoAccounts?: DemoAccountOption[];
  onSubmitCredentials?: (email: string, password: string) => Promise<void> | void;
}

const COMMUNITY_BADGES = [
  { initials: 'AD', bg: '#0052ff' },
  { initials: 'RK', bg: '#0284c7' },
  { initials: 'MJ', bg: '#059669' },
  { initials: 'SP', bg: '#1e293b' },
];

export function SignIn1({
  initialEmail = '',
  error: externalError = null,
  isSubmitting = false,
  demoAccounts = [],
  onSubmitCredentials,
}: SignIn1Props) {
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  const displayedError = externalError || localError;

  function validateEmail(value: string) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!email.trim() || !password) {
      setLocalError('Please enter both email and password.');
      return;
    }
    if (!validateEmail(email.trim())) {
      setLocalError('Please enter a valid email address.');
      return;
    }
    setLocalError(null);
    if (onSubmitCredentials) {
      void onSubmitCredentials(email.trim(), password);
    }
  }

  return (
    <div className="kd-auth-stage">
      {/* Centered Glass Card */}
      <div className="kd-auth-glass-card">
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: 20,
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
            <span
              style={{
                fontSize: 11,
                fontWeight: 600,
                letterSpacing: '0.07em',
                textTransform: 'uppercase',
                color: '#0052ff',
              }}
            >
              Portal Access
            </span>
          </div>

          {/* Circular Brand Crest */}
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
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
              Kinodoc
            </h2>
            <p
              style={{
                margin: '0 0 18px',
                fontSize: 13,
                color: '#475569',
                textAlign: 'center',
                lineHeight: 1.45,
              }}
            >
              Sign in to your Digital Locker, Seva Kendra, or Officer desk
            </p>
          </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div>
            <label htmlFor="kd-signin-email" className="kd-auth-field-label">
              Email address
            </label>
            <input
              id="kd-signin-email"
              placeholder="name@demo.kinodoc.in"
              type="email"
              required
              value={email}
              className="kd-auth-input"
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>

          <div>
            <label htmlFor="kd-signin-password" className="kd-auth-field-label">
              Password
            </label>
            <input
              id="kd-signin-password"
              placeholder="Enter your password"
              type="password"
              required
              value={password}
              className="kd-auth-input"
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>

          {displayedError ? (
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
              {displayedError}
            </div>
          ) : null}

          <button
            type="submit"
            disabled={isSubmitting || !email.trim() || !password}
            className="kd-auth-submit-btn"
          >
            {isSubmitting ? 'Signing in...' : 'Sign in'}
          </button>

          {demoAccounts.length > 0 ? (
            <>
              <div
                style={{
                  borderTop: '1px solid rgba(15, 23, 42, 0.08)',
                  marginBlock: 6,
                  paddingTop: 12,
                }}
              >
                <p
                  style={{
                    margin: '0 0 8px',
                    fontSize: 11,
                    fontWeight: 600,
                    letterSpacing: '0.06em',
                    textTransform: 'uppercase',
                    color: '#64748b',
                  }}
                >
                  Quick demo accounts (1-click sign in)
                </p>
                <div className="kd-role-grid">
                  {demoAccounts.map((acct) => (
                    <button
                      key={acct.email}
                      type="button"
                      disabled={isSubmitting}
                      className="kd-auth-demo-btn"
                      onClick={() => {
                        setEmail(acct.email);
                        setPassword(acct.password);
                        setLocalError(null);
                        if (onSubmitCredentials) {
                          void onSubmitCredentials(acct.email, acct.password);
                        }
                      }}
                    >
                      <span style={{ fontSize: 11, color: '#0052ff', fontWeight: 600 }}>
                        {acct.roleLabel}
                      </span>
                      <span style={{ fontSize: 13, fontWeight: 600, color: '#0f172a' }}>
                        {acct.name}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </>
          ) : null}

          <p
            style={{
              margin: '4px 0 0',
              fontSize: 12.5,
              color: '#475569',
              textAlign: 'center',
            }}
          >
            Don&apos;t have an account?{' '}
            <Link
              to="/register"
              style={{ color: '#0052ff', fontWeight: 600, textDecoration: 'underline' }}
            >
              Create citizen account
            </Link>
          </p>
        </form>
      </div>

      {/* Bottom Trust Row & Monogram Stack */}
      <div
        style={{
          position: 'relative',
          zIndex: 2,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          textAlign: 'center',
        }}
      >
        <p style={{ margin: 0, fontSize: 13, color: '#475569' }}>
          Built for <strong style={{ color: '#0f172a' }}>citizens, Seva Kendras</strong>, and
          revenue verification teams.
        </p>
        <div className="kd-auth-avatar-stack" aria-hidden="true">
          {COMMUNITY_BADGES.map((item) => (
            <span
              key={item.initials}
              className="kd-auth-avatar-chip"
              style={{ backgroundColor: item.bg }}
            >
              {item.initials}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

export default SignIn1;
