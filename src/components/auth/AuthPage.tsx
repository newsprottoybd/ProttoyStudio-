import React, { useState } from 'react';
import { useAuth } from '../../context/AuthContext.tsx';
import { apiRequest } from '../../services/api.ts';

interface AuthPageProps {
  onSuccessLogin: () => void;
}

export const AuthPage: React.FC<AuthPageProps> = ({ onSuccessLogin }) => {
  const { login, register, checkApprovalStatus } = useAuth();

  const [activeTab, setActiveTab] = useState<'login' | 'register'>('login');
  const [isPendingView, setIsPendingView] = useState(false);
  const [pendingEmail, setPendingEmail] = useState('');
  const [pendingName, setPendingName] = useState('');

  // Login form state
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginLoading, setLoginLoading] = useState(false);

  // Register form state
  const [regStep, setRegStep] = useState<1 | 2>(1);
  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');
  const [regAdminKey, setRegAdminKey] = useState('');
  const [regLoading, setRegLoading] = useState(false);

  // Alert message
  const [alert, setAlert] = useState<{ message: string; type: 'danger' | 'warning' | 'success' } | null>(null);

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAlert(null);

    if (!loginEmail.trim() || !loginPassword) {
      setAlert({ message: 'অনুগ্রহ করে ইমেইল এবং পাসওয়ার্ড লিখুন', type: 'danger' });
      return;
    }

    setLoginLoading(true);
    const res = await login(loginEmail.trim(), loginPassword);
    setLoginLoading(false);

    if (res.success) {
      onSuccessLogin();
      return;
    }

    if (res.pendingApproval) {
      setPendingEmail(loginEmail.trim());
      setPendingName('');
      setIsPendingView(true);
      setAlert({ message: res.message || 'আপনার অ্যাকাউন্টটি অনুমোদনের অপেক্ষায় রয়েছে।', type: 'warning' });
      return;
    }

    setAlert({ message: res.error || 'ভুল ইমেইল বা পাসওয়ার্ড!', type: 'danger' });
  };

  const handleNextStep = (e: React.FormEvent) => {
    e.preventDefault();
    setAlert(null);

    if (!regName.trim()) {
      setAlert({ message: 'অনুগ্রহ করে পুরো নাম লিখুন', type: 'danger' });
      return;
    }

    if (!regEmail.trim() || !regEmail.includes('@') || !regEmail.includes('.')) {
      setAlert({ message: 'অনুগ্রহ করে একটি সঠিক ইমেইল ঠিকানা লিখুন', type: 'danger' });
      return;
    }

    setRegStep(2);
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAlert(null);

    if (!regName.trim() || !regEmail.trim()) {
      setRegStep(1);
      setAlert({ message: 'অনুগ্রহ করে নাম ও ইমেইল পূরণ করুন', type: 'danger' });
      return;
    }

    if (!regPassword) {
      setAlert({ message: 'অনুগ্রহ করে পাসওয়ার্ড লিখুন', type: 'danger' });
      return;
    }

    if (regPassword.length < 8) {
      setAlert({ message: 'পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের হতে হবে', type: 'danger' });
      return;
    }

    if (regPassword !== regConfirmPassword) {
      setAlert({ message: 'পাসওয়ার্ড দুটি মিলছে না!', type: 'danger' });
      return;
    }

    setRegLoading(true);
    const res = await register(regName.trim(), regEmail.trim(), regPassword, undefined, regAdminKey.trim());
    setRegLoading(false);

    if (res.success) {
      if (res.pendingApproval) {
        setPendingEmail(regEmail.trim());
        setPendingName(regName.trim());
        setIsPendingView(true);
        setAlert({
          message: 'নিবন্ধন সফলভাবে জমা হয়েছে! আপনার অ্যাকাউন্টটি বর্তমানে পেন্ডিং রয়েছে। কর্তৃপক্ষের অনুমোদন পেলে লগইন করতে পারবেন।',
          type: 'warning'
        });
      } else {
        onSuccessLogin();
      }
      return;
    }

    setAlert({ message: res.message || 'নিবন্ধন সম্পন্ন করা যায়নি।', type: 'danger' });
  };

  const handleCheckApproval = async () => {
    if (!pendingEmail) return;
    setAlert({ message: 'স্ট্যাটাস পরীক্ষা করা হচ্ছে...', type: 'warning' });
    const res = await checkApprovalStatus(pendingEmail);

    if (res.status === 'approved') {
      setAlert({ message: 'অভিনন্দন! আপনার অ্যাকাউন্ট অনুমোদিত হয়েছে। এখন লগইন করুন।', type: 'success' });
      setTimeout(() => {
        setIsPendingView(false);
        setActiveTab('login');
        setLoginEmail(pendingEmail);
      }, 1200);
    } else if (res.status === 'rejected' || res.status === 'suspended') {
      setAlert({ message: 'আপনার অ্যাকাউন্ট বাতিল বা স্থগিত করা হয়েছে।', type: 'danger' });
    } else {
      setAlert({ message: 'আপনার অ্যাকাউন্টটি এখনও "Pending" অবস্থায় রয়েছে। অ্যাডমিন অনুমোদনের অপেক্ষায় থাকুন।', type: 'warning' });
    }
  };

  return (
    <div
      style={{
        width: '100vw',
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#0e1621',
        padding: '16px'
      }}
    >
      <div className="auth-wrapper">
        {/* Brand Header */}
        <div className="auth-header">
          <div className="auth-logo">P</div>
          <h1 className="auth-title">Prottoy Studio</h1>
          <p className="auth-subtitle">স্মার্ট নিউজ এডিটর ও পাবলিশিং কন্ট্রোল</p>
        </div>

        {/* Tab switcher */}
        {!isPendingView && (
          <div className="auth-tabs">
            <button
              type="button"
              className={`auth-tab-btn ${activeTab === 'login' ? 'active' : ''}`}
              onClick={() => {
                setActiveTab('login');
                setAlert(null);
              }}
            >
              <i className="fa-solid fa-lock" style={{ marginRight: '6px' }}></i> প্রবেশ (Login)
            </button>
            <button
              type="button"
              className={`auth-tab-btn ${activeTab === 'register' ? 'active' : ''}`}
              onClick={() => {
                setActiveTab('register');
                setAlert(null);
              }}
            >
              <i className="fa-solid fa-user-plus" style={{ marginRight: '6px' }}></i> নিবন্ধন (Register)
            </button>
          </div>
        )}

        <div className="auth-body">
          {/* Alert Banner */}
          {alert && (
            <div style={{ marginBottom: '18px' }}>
              <div className={`auth-alert ${alert.type}`} style={{ marginBottom: '0' }}>
                <i
                  className={`fa-solid ${
                    alert.type === 'danger'
                      ? 'fa-circle-exclamation'
                      : alert.type === 'warning'
                      ? 'fa-triangle-exclamation'
                      : 'fa-circle-check'
                  }`}
                  style={{ marginTop: '2px', flexShrink: 0 }}
                ></i>
                <div style={{ flex: 1 }}>{alert.message}</div>
              </div>
            </div>
          )}

          {/* Pending Approval View */}
          {isPendingView ? (
            <div className="pending-card">
              <div className="pending-icon-box">
                <i className="fa-solid fa-clock"></i>
              </div>
              <h2 className="pending-title">অনুমোদনের অপেক্ষায় রয়েছে</h2>
              <p className="pending-desc">
                আপনার অ্যাকাউন্টটি সফলভাবে নিবন্ধিত হয়েছে। সিকিউরিটি সুরক্ষার স্বার্থে একজন সুপার অ্যাডমিন বা মূল অ্যাডমিন আপনার অ্যাকাউন্ট অনুমোদন না করা পর্যন্ত প্রবেশ সংরক্ষিত থাকবে।
              </p>

              <div className="pending-user-info">
                <div>
                  <strong>নাম:</strong> <span>{pendingName || '-'}</span>
                </div>
                <div>
                  <strong>ইমেইল:</strong> <span>{pendingEmail}</span>
                </div>
                <div style={{ marginTop: '4px' }}>
                  <strong>অবস্থা:</strong>{' '}
                  <span style={{ color: '#ffa726', fontWeight: 600 }}>
                    <i className="fa-solid fa-hourglass-half"></i> Pending Approval
                  </span>
                </div>
              </div>

              <button
                type="button"
                className="btn-submit"
                onClick={handleCheckApproval}
                style={{ background: '#242f3d', color: '#fff', border: '1px solid #3d4f65' }}
              >
                <i className="fa-solid fa-rotate"></i>
                <span>অনুমোদন স্ট্যাটাস রিফ্রেশ</span>
              </button>

              <button
                type="button"
                className="btn-submit"
                onClick={() => {
                  setIsPendingView(false);
                  setActiveTab('login');
                  setAlert(null);
                }}
                style={{ marginTop: '8px' }}
              >
                <i className="fa-solid fa-arrow-left"></i>
                <span>লগইন পেজে ফিরুন</span>
              </button>
            </div>
          ) : activeTab === 'login' ? (
            /* Login Form */
            <form onSubmit={handleLoginSubmit}>
              <div className="form-group">
                <label className="form-label" htmlFor="login-email">ইমেইল (Email)</label>
                <div className="input-with-icon">
                  <i className="fa-solid fa-envelope input-icon"></i>
                  <input
                    id="login-email"
                    type="email"
                    className="form-control"
                    placeholder="admin@prottoystudio.com"
                    value={loginEmail}
                    onChange={(e) => setLoginEmail(e.target.value)}
                    required
                    autoComplete="email"
                  />
                </div>
              </div>

              <div className="form-group">
                <label className="form-label" htmlFor="login-password">পাসওয়ার্ড (Password)</label>
                <div className="input-with-icon">
                  <i className="fa-solid fa-key input-icon"></i>
                  <input
                    id="login-password"
                    type="password"
                    className="form-control"
                    placeholder="আপনার পাসওয়ার্ড লিখুন"
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    required
                    autoComplete="current-password"
                  />
                </div>
              </div>

              <button
                type="submit"
                className="btn-submit"
                disabled={loginLoading}
              >
                <i className={`fa-solid ${loginLoading ? 'fa-spinner fa-spin' : 'fa-arrow-right-to-bracket'}`}></i>
                <span>{loginLoading ? 'যাচাই করা হচ্ছে...' : 'লগইন করুন'}</span>
              </button>
            </form>
          ) : regStep === 1 ? (
            /* Register Form: Step 1 (Page 1) */
            <form onSubmit={handleNextStep}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px', padding: '8px 12px', background: 'rgba(42,172,200,0.08)', borderRadius: '8px', border: '1px solid rgba(42,172,200,0.2)' }}>
                <span style={{ fontSize: '12px', color: '#2aacc8', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <i className="fa-solid fa-circle-info"></i> ধাপ ১ / ২: প্রাথমিক তথ্য
                </span>
                <span style={{ fontSize: '11px', color: '#7f91a4' }}>পরবর্তী ধাপে পাসওয়ার্ড</span>
              </div>

              <div className="form-group">
                <label className="form-label" htmlFor="reg-name">পুরো নাম (Full Name)</label>
                <div className="input-with-icon">
                  <i className="fa-solid fa-user input-icon"></i>
                  <input
                    id="reg-name"
                    type="text"
                    className="form-control"
                    placeholder="যেমন: ফয়সাল আহমেদ"
                    value={regName}
                    onChange={(e) => setRegName(e.target.value)}
                    required
                    autoComplete="name"
                    autoFocus
                  />
                </div>
              </div>

              <div className="form-group">
                <label className="form-label" htmlFor="reg-email">ইমেইল ঠিকানা (Email Address)</label>
                <div className="input-with-icon">
                  <i className="fa-solid fa-envelope input-icon"></i>
                  <input
                    id="reg-email"
                    type="email"
                    className="form-control"
                    placeholder="example@domain.com"
                    value={regEmail}
                    onChange={(e) => setRegEmail(e.target.value)}
                    required
                    autoComplete="email"
                  />
                </div>
              </div>

              <button
                type="submit"
                className="btn-submit"
              >
                <span>পরবর্তী (Next)</span>
                <i className="fa-solid fa-arrow-right"></i>
              </button>
            </form>
          ) : (
            /* Register Form: Step 2 (Page 2) */
            <form onSubmit={handleRegisterSubmit}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px', padding: '8px 12px', background: 'rgba(42,172,200,0.08)', borderRadius: '8px', border: '1px solid rgba(42,172,200,0.2)' }}>
                <div style={{ fontSize: '12px', color: '#2aacc8', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <i className="fa-solid fa-lock"></i> ধাপ ২ / ২: পাসওয়ার্ড ও নিরাপত্তা
                </div>
                <button
                  type="button"
                  onClick={() => setRegStep(1)}
                  style={{ background: 'transparent', border: 'none', color: '#2aacc8', fontSize: '11px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px' }}
                >
                  <i className="fa-solid fa-pen-to-square"></i> পরিবর্তন
                </button>
              </div>

              <div style={{ fontSize: '12px', color: '#7f91a4', marginBottom: '14px', padding: '6px 10px', background: '#121c27', borderRadius: '6px', border: '1px solid #1a2533', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ color: '#fff', fontWeight: 600 }}>{regName}</span>
                <span style={{ color: '#7f91a4' }}>{regEmail}</span>
              </div>

              <div className="form-group">
                <label className="form-label" htmlFor="reg-password">পাসওয়ার্ড (Password)</label>
                <div className="input-with-icon">
                  <i className="fa-solid fa-lock input-icon"></i>
                  <input
                    id="reg-password"
                    type="password"
                    className="form-control"
                    placeholder="কমপক্ষে ৮ অক্ষরের পাসওয়ার্ড লিখুন"
                    value={regPassword}
                    onChange={(e) => setRegPassword(e.target.value)}
                    required
                    minLength={8}
                    autoComplete="new-password"
                    autoFocus
                  />
                </div>
                <small style={{ fontSize: '11px', color: '#7f91a4', marginTop: '3px', display: 'block' }}>
                  পাসওয়ার্ড কমপক্ষে ৮ অক্ষর হতে হবে।
                </small>
              </div>

              <div className="form-group">
                <label className="form-label" htmlFor="reg-confirm-password">পাসওয়ার্ড নিশ্চিত করুন (Confirm Password)</label>
                <div className="input-with-icon">
                  <i className="fa-solid fa-shield-check input-icon"></i>
                  <input
                    id="reg-confirm-password"
                    type="password"
                    className="form-control"
                    placeholder="পাসওয়ার্ড পুনরায় লিখুন"
                    value={regConfirmPassword}
                    onChange={(e) => setRegConfirmPassword(e.target.value)}
                    required
                    minLength={8}
                    autoComplete="new-password"
                  />
                </div>
              </div>

              <div className="form-group">
                <label className="form-label" htmlFor="reg-admin-key" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span>সিক্রেট কী (Secret Key) — ঐচ্ছিক</span>
                </label>
                <div className="input-with-icon">
                  <i className="fa-solid fa-key input-icon"></i>
                  <input
                    id="reg-admin-key"
                    type="password"
                    className="form-control"
                    placeholder="Secret Key থাকলে লিখুন (ঐচ্ছিক)"
                    value={regAdminKey}
                    onChange={(e) => setRegAdminKey(e.target.value)}
                    autoComplete="off"
                  />
                </div>
              </div>

              <div style={{ display: 'flex', gap: '10px', marginTop: '16px' }}>
                <button
                  type="button"
                  className="btn-submit"
                  onClick={() => setRegStep(1)}
                  style={{
                    flex: '1',
                    background: '#242f3d',
                    color: '#fff',
                    border: '1px solid #3d4f65',
                    marginTop: 0
                  }}
                >
                  <i className="fa-solid fa-arrow-left"></i>
                  <span>পূর্ববর্তী</span>
                </button>

                <button
                  type="submit"
                  className="btn-submit"
                  disabled={regLoading}
                  style={{ flex: '2', marginTop: 0 }}
                >
                  <i className={`fa-solid ${regLoading ? 'fa-spinner fa-spin' : 'fa-user-plus'}`}></i>
                  <span>{regLoading ? 'জমা হচ্ছে...' : 'নিবন্ধন জমা দিন'}</span>
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
