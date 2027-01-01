import { useEffect, useRef, useState } from 'react';
import { supabase, trackPageView, fetchProgramStats } from '../../utils/supabase';
import { router } from '../../router';
import { TurnstileWidget, CAPTCHA_REQUIRED } from './TurnstileWidget';
import { PENDING_PLAN_KEY } from '../../utils/checkout';
import { TRIAL_MATCH_LIMIT } from '../../constants';
import { PasswordInput } from './PasswordInput';
import { AuthSplit } from './AuthSplit';
import { TOP_FEATURES, MORE_FEATURES } from './loginFeatures';
import { PASSES_ENABLED } from '../../constants';

const PROGRAM_COUNT_CACHE_KEY = 'vantage_program_stats_all';
const PROGRAM_COUNT_CACHE_MS = 24 * 60 * 60 * 1000;
const MIN_ADDED_SHOWN = 5; // a small "added" number makes growth look slow, so hide it

const TESTIMONIALS = [
  { quote: 'My assistant coach was blown away by the match breakdown in our meeting after the game.', author: 'Fieldcrest HS' },
  { quote: 'It has made my life so much easier and given me access to everything I need in-match and post game.', author: 'Grace' },
  { quote: '[Vantage] worked great. I loved it.', author: 'Sullivan HS' },
];

function friendlyAuthError(msg) {
  if (!msg) return 'Something went wrong. Please try again.';
  // Never expose raw JWTs or Bearer tokens to the user
  if (/^Bearer/i.test(msg) || /^ey[A-Za-z0-9_-]{10,}\.ey/.test(msg)) {
    return 'Authentication service error. Please try again or contact vantagevb@gmail.com.';
  }
  if (/invalid login credentials/i.test(msg)) return 'Incorrect email or password.';
  if (/email not confirmed/i.test(msg))        return 'Please confirm your email before logging in.';
  if (/too many requests/i.test(msg))          return 'Too many attempts. Please wait a moment and try again.';
  if (/network/i.test(msg) || /fetch/i.test(msg)) return 'Network error. Check your connection and try again.';
  return 'Something went wrong. Please try again.';
}

// With Season Passes on, these answers replace the package ones (keyed by the old question).
const PASS_FAQ = {
  'Can a JV coach and Varsity coach share one account?': [{ q: 'Can a JV coach and Varsity coach share one account?', a: 'Yes — with 2 Season Passes ($139.99 together), one for each team. Each coach records their own team, then taps "Sync Now" with internet on to combine the data.' }],
  'Does it work for middle school teams?': [{ q: 'Does it work for middle school teams?', a: 'Yes — pick Middle School when you add your school. Teams use 8th Grade, 7th Grade, 6th Grade, A Team or B Team levels, players use 6th–8th grades, and 8th graders move up to high school at season end. One login can hold your high school and middle school teams, with a pass for each team.' }],
  'How long does a plan last?': [{ q: 'How long does a Season Pass last?', a: '9 months from the day you buy it — for example, a pass bought March 10 is good through the end of December 10. There\'s nothing to activate: just choose which team the pass is for. The 9 months start at purchase, even if you haven\'t picked a team yet. When a pass ends, you can\'t start new matches for that team until you buy another pass, but all your stats, records and reports stay saved and viewable.' }],
  'Does my plan renew automatically?': [
    { q: 'Does it renew automatically?', a: 'No — you are never charged automatically. When a pass ends, you choose whether to buy another.' },
    { q: 'Can I get a refund?', a: 'Season Passes start as soon as you buy them, so all sales are final, except billing mistakes or where the law requires a refund.' },
  ],
  'Can I add more teams later?': [
    { q: 'Can I add more teams later?', a: 'Yes — buy another pass anytime for $79.99. Passes cost less when you buy several together.' },
    { q: 'Can I move a pass to another team?', a: 'Within 24 hours of choosing a team (and before playing a match), you can delete that team and use the pass on another one. After that, the pass stays with that team. Questions? Email vantagevb@gmail.com.' },
  ],
};

// key = the plan to buy after sign-up; the trial has none.
const PRICES = [
  { key: null,          label: 'Trial',   price: 'Free',    desc: `1 team · ${TRIAL_MATCH_LIMIT} matches` },
  { key: '1_team',      label: '1 Team',  price: '$79.99',  desc: '1 team · 50 matches/season' },
  { key: '2_teams',     label: '2 Teams', price: '$139.99', desc: '2 teams · 50 matches/season each' },
  { key: '3_teams',     label: '3 Teams', price: '$189.99', desc: '3 teams · 50 matches/season each' },
  { key: '4_teams',     label: '4 Teams', price: '$229.99', desc: '4 teams · 50 matches/season each' },
  { key: '5plus_teams', label: '5 Teams', price: '$259.99', desc: '5 teams · 50 matches/season each' },
].map((p, i) => (PASSES_ENABLED && p.key
  ? { ...p, label: `${i} Season Pass${i > 1 ? 'es' : ''}`, desc: i > 1 ? `${i} teams · 50 matches each` : '1 team · 50 matches' }
  : p));

// Large-print version of the app's Win Probability card (sample numbers from "Win Prob.png").
function WinChanceCard() {
  return (
    <div role="img" aria-label="Example win probability card: 78% projected set win, 58% sideout, 53% break" className="rounded-2xl border border-slate-700 bg-slate-800 p-6 lg:p-8">
      <p className="text-base text-slate-300">Projected set win</p>
      <p className="brand-heading mt-1 text-6xl lg:text-7xl leading-none text-emerald-400">78%</p>
      <div className="mt-5 h-3 overflow-hidden rounded-full bg-slate-700"><div className="h-full w-[78%] rounded-full bg-emerald-500" /></div>
      <div className="mt-7 grid grid-cols-2 gap-6 border-t border-slate-700 pt-5">
        {[['Sideout', '58%', 'when receiving', 'text-amber-400'], ['Break', '53%', 'when serving', 'text-emerald-400']].map(([label, pct, when, color]) => (
          <div key={label}>
            <p className="text-base text-slate-300">{label}</p>
            <p className={`brand-heading text-3xl leading-tight ${color}`}>{pct}</p>
            <p className="text-sm text-slate-400">{when}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

function Chevron({ className = '' }) {
  return (
    <svg aria-hidden="true" className={`w-5 h-5 shrink-0 text-slate-400 transition-transform ${className}`} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 7.5l5 5 5-5" />
    </svg>
  );
}

export function LoginPage({ onSignup, startOnForm = false }) {
  const [showForm,   setShowForm]   = useState(startOnForm);
  const [email,      setEmail]      = useState('');
  const [password,   setPassword]   = useState('');
  const [error,      setError]      = useState('');
  const [loading,    setLoading]    = useState(false);
  const [forgotSent,   setForgotSent]   = useState(false);
  const [captchaToken, setCaptchaToken] = useState(null);
  const [programCount, setProgramCount] = useState(null);
  const [programAdded, setProgramAdded] = useState(0);
  const passRef = useRef(null);
  const turnstileRef = useRef(null);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
    document.title = 'Vantage: Volleyball Stats App for Coaches';
    trackPageView('login');
  }, []);

  useEffect(() => {
    const cached = JSON.parse(localStorage.getItem(PROGRAM_COUNT_CACHE_KEY) || 'null');
    if (cached && Date.now() - cached.ts < PROGRAM_COUNT_CACHE_MS && typeof cached.count === 'number') {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- intentional (reviewed 2026-12-20): resets/loading state when inputs change; works as intended
      setProgramCount(cached.count);
      setProgramAdded(cached.added ?? 0);
      return;
    }
    fetchProgramStats().then(stats => {
      if (stats == null) return;
      setProgramCount(stats.total);
      setProgramAdded(stats.added);
      localStorage.setItem(PROGRAM_COUNT_CACHE_KEY, JSON.stringify({ count: stats.total, added: stats.added, ts: Date.now() }));
    });
  }, []);

  useEffect(() => {
    if (showForm) window.scrollTo({ top: 0, behavior: 'instant' });
  }, [showForm]);

  // Forget any paid plan tapped earlier, so a free trial never lands on checkout.
  function startTrial() {
    localStorage.removeItem(PENDING_PLAN_KEY);
    onSignup();
  }

  function scrollToSection(id) {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  async function handleLogin() {
    if (!email || !password) { setError('Please enter your email and password.'); return; }
    if (CAPTCHA_REQUIRED && !captchaToken) { setError('Please complete the verification challenge.'); return; }
    setLoading(true);
    setError('');
    const { error } = await supabase.auth.signInWithPassword({
      email: email.trim().toLowerCase(),
      password,
      options: { captchaToken: captchaToken ?? undefined },
    });
    turnstileRef.current?.reset();
    setCaptchaToken(null);
    if (error) {
      setError(friendlyAuthError(error.message));
      setLoading(false);
    } else {
      router.navigate('/', { replace: true });
    }
  }

  async function handleForgot() {
    if (!email.trim()) { setError('Enter your email above first.'); return; }
    if (CAPTCHA_REQUIRED && !captchaToken) { setError('Please complete the verification challenge.'); return; }
    setError('');
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
      redirectTo: window.location.origin,
      captchaToken: captchaToken ?? undefined,
    });
    turnstileRef.current?.reset();
    setCaptchaToken(null);
    if (error) {
      setError(friendlyAuthError(error.message));
      return;
    }
    setForgotSent(true);
  }

  function closeForm() {
    setShowForm(false); setError(''); setForgotSent(false); setEmail(''); setPassword('');
  }

  const waitingOnCheck = CAPTCHA_REQUIRED && !captchaToken && !loading;
  const inp = 'w-full min-h-[54px] rounded-xl border border-slate-500 bg-slate-950 px-4 py-3 text-[17px] text-white placeholder-slate-500 outline-none focus:border-primary focus:ring-2 focus:ring-primary/30 transition-all disabled:opacity-50 disabled:cursor-not-allowed';

  if (showForm) {
    return (
      <AuthSplit
        title="Your team, your stats, ready for the next match"
        footer={<>Need help? <a href="mailto:vantagevb@gmail.com" className="underline">vantagevb@gmail.com</a></>}
        onHome={closeForm}
        visual={<WinChanceCard />}
        showBack
      >
        <div className="flex flex-col gap-5">
          <div>
            <h1 className="brand-heading text-[34px] leading-tight">Welcome back, Coach</h1>
            <p className="mt-2 text-[17px] text-slate-300">Log in to your Vantage account.</p>
          </div>
          <div>
            <label htmlFor="login-email" className="mb-2 block font-semibold text-slate-200">Email</label>
            <input
              id="login-email"
              type="email"
              inputMode="email"
              autoComplete="email"
              autoFocus
              placeholder="you@school.org"
              value={email}
              disabled={loading}
              onChange={e => { setEmail(e.target.value); setError(''); setForgotSent(false); }}
              onKeyDown={e => e.key === 'Enter' && passRef.current?.focus()}
              className={inp}
            />
          </div>
          <div>
            <label htmlFor="login-password" className="mb-2 block font-semibold text-slate-200">Password</label>
            <PasswordInput
              id="login-password"
              ref={passRef}
              autoComplete="current-password"
              placeholder="Your password"
              value={password}
              disabled={loading}
              onChange={e => { setPassword(e.target.value); setError(''); }}
              onKeyDown={e => e.key === 'Enter' && handleLogin()}
              className={inp}
            />
            <div className="text-right">
              <button
                type="button"
                onClick={handleForgot}
                disabled={CAPTCHA_REQUIRED && !captchaToken}
                className="py-3 text-base text-slate-300 underline hover:text-white transition-colors disabled:opacity-50"
              >
                Forgot password?
              </button>
            </div>
          </div>

          <TurnstileWidget ref={turnstileRef} onToken={setCaptchaToken} />

          {error      && <p role="alert" className="text-base text-red-400 text-center">{error}</p>}
          {forgotSent && <p role="status" className="text-base text-emerald-400 text-center">Reset link sent — check your email</p>}

          <button
            onClick={handleLogin}
            disabled={loading || waitingOnCheck}
            className={`w-full min-h-[56px] rounded-xl text-[19px] font-bold transition ${waitingOnCheck ? 'bg-slate-800 text-slate-300' : 'bg-primary text-white active:scale-[0.97] disabled:opacity-50'}`}
          >
            {loading ? 'Signing in…' : waitingOnCheck ? 'Waiting for security check…' : 'Log in'}
          </button>
          <p className="text-center text-base text-slate-300">
            New to Vantage?{' '}
            <button type="button" onClick={startTrial} className="py-3 font-semibold text-white underline">Start free trial</button>
          </p>
        </div>
      </AuthSplit>
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 text-white animate-fade-in">
      <header className="sticky top-0 z-30 border-b border-slate-800 bg-slate-950" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
        <div className="mx-auto max-w-[1280px] px-4 sm:px-8 lg:px-10 py-3 flex items-center justify-between gap-3">
          <img src="/logo.png" alt="Vantage" className="block h-auto w-32 sm:w-[170px] -translate-y-[3px]" />
          <nav aria-label="Main" className="flex items-center gap-3 sm:gap-6 text-sm sm:text-base">
            <button type="button" onClick={() => scrollToSection('pricing-section')} className="py-3 font-medium text-slate-100 hover:text-white transition-colors">Pricing</button>
            <button type="button" onClick={() => scrollToSection('faq-section')} className="py-3 font-medium text-slate-100 hover:text-white transition-colors">FAQs</button>
            <button type="button" onClick={() => setShowForm(true)} className="min-h-[44px] rounded-[10px] border border-slate-500 px-4 sm:px-5 font-semibold text-white hover:border-slate-300 transition-colors">Log in</button>
            <button type="button" onClick={startTrial} className="hidden sm:block min-h-[44px] rounded-[10px] bg-primary px-5 font-semibold text-white active:scale-[0.97] transition-transform">Start free trial</button>
          </nav>
        </div>
      </header>

      {/* ── Top: what it is + trial button on the left, live clip on the right ── */}
      <section className="mx-auto max-w-[1280px] px-4 sm:px-8 lg:px-10 py-10 lg:py-[72px] grid items-center gap-10 lg:gap-14 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div className="flex flex-col gap-5">
          <h1 className="brand-heading text-4xl sm:text-5xl xl:text-[52px] leading-[1.07] sm:leading-[1.07] xl:leading-[1.07]">
            Know why you&apos;re winning, while there&apos;s still time to change it.
          </h1>
          <p className="text-[19px] leading-normal text-slate-300">Live volleyball stats for coaches, right from your iPad. Works online or offline.</p>
          <div className="w-full max-w-[360px]">
            <button
              onClick={startTrial}
              className="w-full min-h-[56px] rounded-xl bg-primary text-[19px] font-bold text-white active:scale-[0.97] transition-transform"
            >
              Start free trial
            </button>
            <p className="mt-3 text-center text-base text-slate-300">{TRIAL_MATCH_LIMIT} matches free. No credit card.</p>
          </div>
          <p className="border-t border-slate-800 pt-4 text-base text-slate-400">Created by a lifelong player and coach.</p>
        </div>
        <div className="rounded-2xl lg:rounded-3xl border border-slate-600 bg-slate-800 p-2 sm:p-3 shadow-2xl shadow-black">
          <img
            src="/screenshots/live-demo.webp"
            alt="Clip of a coach logging an ace, kills and a pass in Vantage Point live stat tracking"
            className="block w-full rounded-lg lg:rounded-xl"
            style={{ aspectRatio: '1280 / 670' }}
          />
        </div>
      </section>

      {/* ── Proof: coach quotes + program count ── */}
      <section aria-label="What coaches say" className="border-y border-slate-800 bg-slate-900">
        <div className="mx-auto max-w-[1280px] px-4 sm:px-8 lg:px-10 py-10">
          <div className="grid gap-8 md:grid-cols-3 lg:gap-14">
            {TESTIMONIALS.map((t) => (
              <figure key={t.author}>
                <blockquote className="text-lg leading-normal">&ldquo;{t.quote}&rdquo;</blockquote>
                <figcaption className="mt-2 text-[15px] text-slate-400">{t.author}</figcaption>
              </figure>
            ))}
          </div>
          {programCount != null && programCount > 0 && (
            <p className="mt-8 border-t border-slate-800 pt-6 text-center text-lg text-slate-300">
              Tracking stats for <span className="font-bold text-white">{programCount}</span> program{programCount === 1 ? '' : 's'}
              {programAdded >= MIN_ADDED_SHOWN && <span className="text-green-400"> (▲ {programAdded} added in the last 30 days)</span>}
            </p>
          )}
        </div>
      </section>

      {/* ── The five best features, picture and words switching sides ── */}
      <section aria-label="Features" className="mx-auto max-w-[1280px] px-4 sm:px-8 lg:px-10 py-14 lg:py-20 flex flex-col gap-14 lg:gap-24">
        {TOP_FEATURES.map(({ title, text, img }, i) => (
          <div key={title} className="grid items-center gap-6 md:gap-10 lg:gap-14 md:grid-cols-12">
            <div className={`md:col-span-5 ${i % 2 ? 'md:order-2' : ''}`}>
              <h2 className="brand-heading text-3xl lg:text-[40px] leading-tight lg:leading-[1.12]">{title}</h2>
              <p className="mt-4 text-lg lg:text-[19px] leading-relaxed text-slate-300">{text}</p>
            </div>
            <img loading="lazy" width={img.w} height={img.h} src={img.src} alt={img.alt} className="md:col-span-7 block w-full h-auto rounded-xl border border-slate-700" />
          </div>
        ))}
        <details className="group rounded-2xl border border-slate-700 bg-slate-900">
          <summary className="flex min-h-[64px] cursor-pointer list-none items-center justify-center gap-3 px-5 text-lg font-semibold text-white [&::-webkit-details-marker]:hidden">
            <span className="group-open:hidden">See all features</span>
            <span className="hidden group-open:inline">Hide features</span>
            <Chevron className="group-open:rotate-180" />
          </summary>
          <div className="grid gap-x-12 gap-y-12 border-t border-slate-700 p-5 sm:p-8 md:grid-cols-2">
            {MORE_FEATURES.map(({ title, imgs, text }) => (
              <div key={title}>
                <h3 className="brand-heading text-xl sm:text-2xl leading-tight">{title}</h3>
                {imgs.map((m) => (
                  <img key={m.src} loading="lazy" width={m.w} height={m.h} src={m.src} alt={m.alt} className={`mt-4 block h-auto rounded-lg ${m.h > m.w ? 'w-[72px]' : 'w-full'}`} />
                ))}
                {text.map((t) => <p key={t} className="mt-4 text-base leading-relaxed text-slate-300">{t}</p>)}
              </div>
            ))}
          </div>
        </details>
      </section>

      {/* ── Pricing ── */}
      <section id="pricing-section" className="scroll-mt-[72px] border-y border-slate-800 bg-slate-900">
        <div className="mx-auto max-w-[1080px] px-4 sm:px-8 py-14 lg:py-20">
          <div className="text-center">
            <h2 className="brand-heading text-3xl sm:text-[40px] leading-tight">{PASSES_ENABLED ? 'Season Passes from $79.99' : 'Plans from $79.99/season'}</h2>
            {PASSES_ENABLED && <p className="mx-auto mt-4 max-w-[36em] text-lg text-slate-300">One pass covers one team for 9 months, up to 50 matches. One payment. It never renews by itself.</p>}
          </div>
          <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {PRICES.map(({ key, label, price, desc }) => (
              <button
                key={label}
                type="button"
                onClick={key ? () => { localStorage.setItem(PENDING_PLAN_KEY, key); onSignup(); } : startTrial}
                className={`flex flex-col rounded-2xl border bg-slate-950 p-6 text-left transition-colors active:scale-[0.98] ${key ? 'border-slate-700 hover:border-slate-400' : 'border-primary'}`}
              >
                <span className="text-lg font-semibold text-white">{label}</span>
                <span className="brand-heading mt-1 text-[34px] leading-tight text-white">{price}{key && !PASSES_ENABLED && <span className="text-base text-slate-400"> /season</span>}</span>
                <span className="mt-2 text-base text-slate-300">{desc}</span>
                <span className="mt-5 text-base font-semibold text-white underline">{key ? 'Choose' : 'Start free trial'}</span>
              </button>
            ))}
          </div>
          {PASSES_ENABLED && (
            <p className="mt-6 text-center text-lg text-slate-300">
              Need more than 5? <a href="mailto:vantagevb@gmail.com?subject=More%20than%205%20Season%20Passes" className="font-semibold text-white underline">Contact us</a>
            </p>
          )}
        </div>
      </section>

      {/* ── FAQ ── */}
      <section id="faq-section" className="scroll-mt-[72px] mx-auto max-w-[860px] px-4 sm:px-8 py-14 lg:py-20">
        <h2 className="brand-heading text-center text-3xl sm:text-[40px] leading-tight">Questions coaches ask</h2>
        <div className="mt-8 border-t border-slate-700">
          {[
            { q: 'Does it work at an away gym with no WiFi or cell signal?', a: 'Yes — Vantage is fully offline-first. Every stat is saved directly on your device, no internet needed to record a match.' },
            { q: 'Can a JV coach and Varsity coach share one account?', a: 'Yes — with 2 Season Passes ($139.99 together), one for each team. Each coach records their own team, then taps "Sync Now" in Settings with internet on to combine the data.' },
            { q: 'Does it work for middle school teams?', a: 'Yes — pick Middle School when you add your school. Teams use 8th Grade, 7th Grade, 6th Grade, A Team or B Team levels, players use 6th–8th grades, and 8th graders move up to high school at season end. One login can hold your high school and middle school teams with a Season Pass for each team.' },
            { q: 'What if I lose or replace my iPad, tablet or phone?', a: 'Your data isn\'t lost as long as you\'ve backed up — tap Sync Now in Settings → Data after each match to keep your cloud copy current, or save a backup file there. On your new device, log in and tap Restore from Cloud (or Import Backup) in Settings → Data to bring everything back.' },
            { q: 'Is there a trial?', a: 'Yes — a trial account can start 1 team and utilize five matches (whether exhibition or regular season), with all Vantage features accessible. No credit card required for sign up.' },
            { q: 'Is it hard to learn?', a: 'Most coaches get comfortable within their first few matches, and your 5 free trial matches are a great way to practice. Vantage has built-in help guides, tips, and pop-ups that walk you through each screen. We\'re also actively developing online walkthrough tutorials that go over specific parts of the platform. Need help? Customer support is available at vantagevb@gmail.com.' },
            { q: 'How long does a plan last?', a: '9 months from the day you buy it.' },
            { q: 'Does my plan renew automatically?', a: 'No — you are never charged automatically. When your plan ends, you choose whether to buy the next season.' },
            { q: 'Can I add more teams later?', a: 'Yes — buy another pass anytime for $79.99. Passes cost less when you buy several together.' },
            { q: 'What devices does it work on?', a: 'iPads and other tablets, computers, and phones. It runs in your web browser, and you can add it to your home screen like an app. We recommend a tablet for tracking live matches.' },
            { q: 'Can I export my stats to MaxPreps or a spreadsheet?', a: 'Yes — download a MaxPreps-ready file and upload it to MaxPreps, plus PDF and CSV export after every match.' },
          ].flatMap((item) => (PASSES_ENABLED ? PASS_FAQ[item.q] ?? [item] : [item])).map(({ q, a }) => (
            <details key={q} className="group border-b border-slate-700">
              <summary className="flex min-h-[60px] cursor-pointer list-none items-center justify-between gap-4 py-4 text-lg font-semibold text-white [&::-webkit-details-marker]:hidden">
                {q}
                <Chevron className="group-open:rotate-180" />
              </summary>
              <p className="pb-6 pr-8 text-[17px] leading-relaxed text-slate-300">{a}</p>
            </details>
          ))}
        </div>
      </section>

      {/* ── Last call + footer ── */}
      <section className="border-t border-slate-800 bg-slate-900 px-4 py-14 lg:py-20 text-center">
        <h2 className="brand-heading text-3xl sm:text-[40px] leading-tight">Try it at your next match</h2>
        <p className="mt-4 text-lg text-slate-300">{TRIAL_MATCH_LIMIT} matches free. No credit card.</p>
        <button
          onClick={startTrial}
          className="mt-7 min-h-[56px] w-full max-w-[360px] rounded-xl bg-primary text-[19px] font-bold text-white active:scale-[0.97] transition-transform"
        >
          Start free trial
        </button>
      </section>
      <footer className="border-t border-slate-800" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
        <div className="mx-auto max-w-[1280px] px-4 sm:px-8 lg:px-10 py-8 flex flex-wrap items-center justify-between gap-x-8 gap-y-3 text-base text-slate-300">
          <img src="/logo.png" alt="Vantage" className="block h-auto w-32" />
          <div className="flex flex-wrap items-center gap-x-7">
            <span>Need help? <a href="mailto:vantagevb@gmail.com" className="inline-block py-3 underline hover:text-white">vantagevb@gmail.com</a></span>
            <a href="https://www.instagram.com/vantagestats/" target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 py-3 hover:text-white">
              <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none">
                <defs>
                  <radialGradient id="igLoginGradient" cx="30%" cy="107%" r="150%">
                    <stop offset="0%" stopColor="#fdf497" />
                    <stop offset="5%" stopColor="#fdf497" />
                    <stop offset="45%" stopColor="#fd5949" />
                    <stop offset="60%" stopColor="#d6249f" />
                    <stop offset="90%" stopColor="#285AEB" />
                  </radialGradient>
                </defs>
                <rect x="2" y="2" width="20" height="20" rx="5" ry="5" fill="url(#igLoginGradient)" />
                <circle cx="12" cy="12" r="4" stroke="white" strokeWidth="2" fill="none" />
                <circle cx="17.5" cy="6.5" r="1.1" fill="white" />
              </svg>
              @vantagestats
            </a>
            <a href="/terms" target="_blank" rel="noopener noreferrer" className="py-3 hover:text-white">Terms</a>
            <a href="/privacy" target="_blank" rel="noopener noreferrer" className="py-3 hover:text-white">Privacy</a>
          </div>
        </div>
      </footer>
    </div>
  );
}
