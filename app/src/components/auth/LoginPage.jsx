import { useEffect, useRef, useState } from 'react';
import { NetDivider } from '../ui/NetDivider';
import { supabase, trackPageView, fetchProgramStats } from '../../utils/supabase';
import { router } from '../../router';
import { TurnstileWidget, CAPTCHA_REQUIRED } from './TurnstileWidget';
import { PENDING_PLAN_KEY } from '../../utils/checkout';
import { TRIAL_MATCH_LIMIT } from '../../constants';
import { PasswordInput } from './PasswordInput';
import { PASSES_ENABLED } from '../../constants';

const PROGRAM_COUNT_CACHE_KEY = 'vantage_program_stats_all';
const PROGRAM_COUNT_CACHE_MS = 24 * 60 * 60 * 1000;

const TESTIMONIALS = [
  { quote: 'It covers every base!', author: null },
  { quote: 'It has made my life so much easier and given me access to everything I need in-match and post game.', author: 'Grace' },
  { quote: 'My assistant coach was blown away by the match breakdown in our meeting after the game.', author: 'Fieldcrest HS' },
  { quote: '[Vantage] is so intuitive and in-depth, running the trial was amazing', author: null },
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

// Feature sections (title + photo + caption), prices and FAQs are wider than the sign-in column so
// screenshots are readable on tablets; same width as the video clip above them.
const WIDE_CARD = 'relative left-1/2 -translate-x-1/2 w-[min(88vw,640px)]';

export function LoginPage({ onSignup }) {
  const [phase,      setPhase]      = useState(0);
  const [showForm,   setShowForm]   = useState(false);
  const [email,      setEmail]      = useState('');
  const [password,   setPassword]   = useState('');
  const [error,      setError]      = useState('');
  const [loading,    setLoading]    = useState(false);
  const [forgotSent,   setForgotSent]   = useState(false);
  const [captchaToken, setCaptchaToken] = useState(null);
  const [programCount, setProgramCount] = useState(null);
  const [programAdded, setProgramAdded] = useState(0);
  const [testimonialIdx,     setTestimonialIdx]     = useState(() => Math.floor(Math.random() * TESTIMONIALS.length));
  const [testimonialVisible, setTestimonialVisible] = useState(true);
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

  useEffect(() => {
    if (TESTIMONIALS.length <= 1) return;
    const HOLD_MS = 6000;
    const FADE_MS = 500;
    let outerId, innerId;
    function cycle() {
      outerId = setTimeout(() => {
        setTestimonialVisible(false);
        innerId = setTimeout(() => {
          setTestimonialIdx(prev => {
            let next;
            do { next = Math.floor(Math.random() * TESTIMONIALS.length); } while (next === prev);
            return next;
          });
          setTestimonialVisible(true);
          cycle();
        }, FADE_MS);
      }, HOLD_MS);
    }
    cycle();
    return () => { clearTimeout(outerId); clearTimeout(innerId); };
  }, []);

  useEffect(() => {
    const t1 = setTimeout(() => setPhase(p => Math.max(p, 1)), 80);
    const t2 = setTimeout(() => setPhase(p => Math.max(p, 2)), 80 + 1350);
    const t3 = setTimeout(() => setPhase(p => Math.max(p, 3)), 80 + 1350 + 400);
    const t4 = setTimeout(() => setPhase(p => Math.max(p, 4)), 80 + 1350 + 800);
    const t5 = setTimeout(() => setPhase(p => Math.max(p, 5)), 80 + 1350 + 1400);
    return () => { clearTimeout(t1); clearTimeout(t2); clearTimeout(t3); clearTimeout(t4); clearTimeout(t5); };
  }, []);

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

  const inp = 'w-full rounded-2xl border-2 border-slate-600 bg-slate-800/40 px-5 py-4 text-lg text-white placeholder-slate-500 outline-none focus:border-primary focus:ring-2 focus:ring-primary/30 transition-all disabled:opacity-50 disabled:cursor-not-allowed';

  return (
    <div
      className="min-h-screen bg-slate-950 flex flex-col items-center px-8 animate-fade-in"
      style={{ paddingTop: 'max(env(safe-area-inset-top), 3.5rem)' }}
    >
      {/* Brandmark — outside max-w-sm so it can span full width */}
      <div
        className="w-full mb-6"
        style={{ opacity: phase >= 1 ? 1 : 0, transition: 'opacity 1.3s ease' }}
      >
        {/* left-1/2 centering: on phones 92vw is wider than the padded page, so mx-auto can't center it */}
        <div className="relative left-1/2 -translate-x-1/2" style={{ width: 'min(92vw, 720px)' }}>
          <img
            src="/logo.png"
            alt="VANTAGE"
            className="h-auto w-full block"
          />
          <span className="absolute text-slate-400 select-none" style={{ top: '6%', right: '-1%', fontSize: 'min(3.8vw, 30px)' }}>™</span>
        </div>
      </div>

      <div className="flex flex-col items-center w-full max-w-sm flex-1">

        <div className="flex flex-col items-center gap-5 w-full">
          <p className="pl-[0.25em] text-2xl font-semibold tracking-[0.25em] text-slate-400 flex flex-col items-center gap-1 md:flex-row md:gap-3">
            {['IMMEDIATE', 'IMPACT', 'ANALYTICS'].map((word, i) => (
              <span
                key={word}
                style={{ opacity: phase >= i + 2 ? 1 : 0, transition: 'opacity 0.6s ease' }}
              >
                {word}
              </span>
            ))}
          </p>
          <p
            className="text-lg font-semibold text-white text-center leading-snug"
            style={{ textWrap: 'balance', opacity: phase >= 2 ? 1 : 0, transition: 'opacity 0.8s ease' }}
          >
            Live volleyball stats for coaches, right from your iPad — online or offline.
          </p>
          <p
            className="text-sm text-slate-400 text-center -mt-3"
            style={{ opacity: phase >= 2 ? 1 : 0, transition: 'opacity 0.8s ease' }}
          >
            Developed and created by a lifelong player and coach.
          </p>
          {/* Buttons */}
          <div
            className="w-full flex flex-col gap-4 mt-[0.421875rem]"
            style={{ opacity: phase >= 2 ? 1 : 0, transition: 'opacity 0.8s ease' }}
          >
          {!showForm ? (
            <>
              <button
                onClick={startTrial}
                className="relative overflow-hidden w-full rounded-2xl bg-primary py-3.5 text-white active:scale-[0.97] transition-transform btn-shimmer"
              >
                <span className="block text-xl leading-none font-black tracking-wide">START FREE TRIAL</span>
                <span className="block text-sm leading-none font-semibold mt-2">{TRIAL_MATCH_LIMIT} matches free · No credit card</span>
              </button>
              <button
                type="button"
                onClick={() => scrollToSection('pricing-section')}
                className="-my-2 py-2 text-center text-base font-semibold text-slate-300 hover:text-white transition-colors"
              >
                {PASSES_ENABLED ? <>Season Passes from <span className="font-black text-white">$79.99</span></> : <>Plans from <span className="font-black text-white">$79.99/season</span></>} <span aria-hidden="true">↓</span>
              </button>
              <button
                onClick={() => setShowForm(true)}
                className="w-full rounded-2xl border-2 border-slate-600 bg-slate-800/40 py-3 text-[18.4px] leading-none font-black text-white tracking-wide active:scale-[0.97] transition-transform"
              >
                LOG IN
              </button>

              {/* Looping clip of live stat tracking — wider than the column so it's readable on tablets */}
              <img
                src="/screenshots/live-demo.webp"
                alt="Clip of a coach logging an ace, kills and a pass in Vantage Point live stat tracking"
                className="relative left-1/2 -translate-x-1/2 max-w-none w-[min(88vw,640px)] rounded-xl border border-slate-700 my-2"
                style={{ aspectRatio: '3448 / 1804' }}
              />

              {/* Proof: program count + rotating testimonial, after the screenshot */}
              {programCount != null && programCount > 0 && (
                <p className="text-center text-base font-bold uppercase tracking-wide text-slate-400 -mt-1">
                  Tracking stats for <span className="brand-glow-pulse">{programCount}</span> program{programCount === 1 ? '' : 's'}
                  {programAdded > 0 && (
                    <>
                      <br />
                      <span className="tracking-normal text-green-400" aria-label={`${programAdded} added in the last 30 days`}>
                        (▲ {programAdded} Program{programAdded === 1 ? '' : 's'})
                      </span>
                    </>
                  )}
                </p>
              )}
              {/* Testimonials — every quote sits in the same grid cell (only the current one
                  visible), so the box is always as tall as the longest quote and the page
                  below never shifts when quotes rotate. */}
              <div
                className="w-full text-center px-2 grid items-center"
                style={{ opacity: phase >= 2 ? 1 : 0, transition: 'opacity 0.8s ease' }}
              >
                {TESTIMONIALS.map((t, i) => (
                  <p
                    key={i}
                    className="col-start-1 row-start-1 text-sm italic text-primary"
                    aria-hidden={i !== testimonialIdx}
                    style={{ opacity: i === testimonialIdx && testimonialVisible ? 1 : 0, transition: 'opacity 0.5s ease' }}
                  >
                    &ldquo;{t.quote}&rdquo;
                    {t.author && (
                      <span className="block text-xs not-italic text-primary/70 mt-1">
                        — {t.author}
                      </span>
                    )}
                  </p>
                ))}
              </div>

              <button
                type="button"
                onClick={() => scrollToSection('faq-section')}
                className="self-center w-1/2 rounded-2xl border border-slate-700 bg-slate-800/60 py-3 text-sm font-bold text-white tracking-wide hover:bg-slate-800 active:scale-[0.98] transition-transform"
              >
                View FAQs
              </button>

              {/* ── Pricing ── */}
              <div id="pricing-section" className={`${WIDE_CARD} rounded-2xl border border-slate-700 overflow-hidden`}>
                <p className="px-4 py-3 bg-slate-800/60 text-center text-sm sm:text-xl font-bold text-white tracking-wide">{PASSES_ENABLED ? 'SEASON PASSES' : 'PRICING PLANS'}</p>
                {PASSES_ENABLED && <p className="px-4 pt-3 bg-slate-900/60 text-center text-sm sm:text-lg text-slate-300">1 pass = 1 team for 9 months. One-time payment, never renews by itself.</p>}
                <div className="px-4 pb-4 pt-3 bg-slate-900/60 space-y-2">
                  {/* Trial */}
                  <button
                    type="button"
                    onClick={startTrial}
                    className="w-full rounded-xl border border-slate-700 hover:border-primary/60 bg-transparent hover:bg-primary/5 px-3 py-2.5 flex items-center justify-between transition-colors active:scale-[0.98]"
                  >
                    <div className="text-left">
                      <p className="text-sm sm:text-lg font-bold text-white">Trial</p>
                      <p className="text-xs sm:text-base text-slate-400">1 team · 5 matches</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0 ml-3">
                      <span className="text-sm sm:text-xl font-black" style={{ color: '#e8530b' }}>FREE</span>
                      <span className="text-slate-500">›</span>
                    </div>
                  </button>
                  {[
                    { key: '1_team',      label: '1 Team',   price: '$79.99',  desc: '1 team · 50 matches/season' },
                    { key: '2_teams',     label: '2 Teams',  price: '$139.99', desc: '2 teams · 50 matches/season each' },
                    { key: '3_teams',     label: '3 Teams',  price: '$189.99', desc: '3 teams · 50 matches/season each' },
                    { key: '4_teams',     label: '4 Teams',  price: '$229.99', desc: '4 teams · 50 matches/season each' },
                    { key: '5plus_teams', label: '5 Teams',  price: '$259.99', desc: '5 teams · 50 matches/season each' },
                  ].map((p, i) => (PASSES_ENABLED
                    ? { ...p, label: `${i + 1} Season Pass${i ? 'es' : ''}`, desc: i ? `${i + 1} teams · 50 matches each` : '1 team · 50 matches' }
                    : p)).map(({ key, label, price, desc }) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => {
                        localStorage.setItem(PENDING_PLAN_KEY, key);
                        onSignup();
                      }}
                      className="w-full rounded-xl border border-slate-700 hover:border-primary/60 bg-transparent hover:bg-primary/5 px-3 py-2.5 flex items-center justify-between transition-colors active:scale-[0.98]"
                    >
                      <div className="text-left">
                        <p className="text-sm sm:text-lg font-bold text-white">{label}</p>
                        <p className="text-xs sm:text-base text-slate-400">{desc}</p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0 ml-3">
                        <div className="text-right">
                          <p className="text-sm sm:text-xl font-black" style={{ color: '#e8530b' }}>{price}</p>
                          {!PASSES_ENABLED && <p className="text-[10px] text-slate-500">/season</p>}
                        </div>
                        <span className="text-slate-500">›</span>
                      </div>
                    </button>
                  ))}
                  {PASSES_ENABLED && (
                    <p className="text-sm sm:text-lg text-slate-400 text-center pt-1">
                      Need more than 5? <a href="mailto:vantagevb@gmail.com?subject=More%20than%205%20Season%20Passes" className="text-primary font-semibold">Contact us</a>
                    </p>
                  )}
                </div>
              </div>

              <a
                href="https://www.instagram.com/vantagestats/"
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-center gap-2 text-sm text-slate-400 hover:text-slate-300 transition-colors"
              >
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
              <div className="w-full">
                <NetDivider className="mt-2" />
              </div>
              {/* ── Feature Card: Live Stat View ── */}
              <div className={`${WIDE_CARD} mt-6`}>
                <p
                  className="text-[16px] sm:text-xl sm:leading-none font-black uppercase leading-none tracking-[0.15em] mb-3 text-white"
                >
                  VANTAGE POINT <span className="font-normal normal-case tracking-normal">— Live Stat Phase</span>
                </p>
                <p className="text-sm sm:text-lg text-slate-400 mt-3">
                  Vantage Point (VP) allows you to seamlessly track every aspect on the court. Tag each kill, ace, block, and dig with more detail than ever. As data is logged, Vantage provides you Immediate Impact Analytics to make the most informed coaching decisions.
                </p>
              </div>
              {/* ── Feature Card: Oppo Scoring Bar ── */}
              <div className={`${WIDE_CARD} mt-8`}>
                <p className="text-[16px] sm:text-xl sm:leading-none font-black uppercase leading-none tracking-[0.15em] mb-3 text-white">
                  OPPONENT SCORING BAR
                </p>
                <img loading="lazy" width="300" height="1458" src="/screenshots/OppoBar.png" alt="Opponent Scoring Bar" className="w-[65px] sm:w-[77px] h-auto rounded-xl mx-auto block" />

                <p className="text-sm sm:text-lg text-slate-400 mt-3">
                  Track how your opponent scores. How does your opponent score their points? The Opponent Scoring Bar vertically integrates to the right side of the screen, allowing the user to define if an opponent won the point by Kill, Serving Error, Attacking Error, Ball Handling Error, Net/Under Violation, or Rotation Overlapping Violation. Additionally, the app intuitively awards the opponent an ACE when the home team obtains a 0 rating in serve receive. Now coaches can see which points their team Earned, which were Free from opponent errors, which they Gave away, and which the opponent Earned.
                </p>
              </div>

              {/* ── Feature Card: Where Every Point Comes From ── */}
              <div className={`${WIDE_CARD} mt-8`}>
                <p className="text-[16px] sm:text-xl sm:leading-none font-black uppercase leading-none tracking-[0.15em] mb-3 text-white">
                  WHERE EVERY POINT COMES FROM
                </p>
                <img loading="lazy" width="1952" height="1029" src="/screenshots/point-groups.png" alt="Point Distribution: Earned, Free, Given and Oppo Earned" className="w-full rounded-xl" />

                <p className="text-sm sm:text-lg text-slate-400 mt-3">
                  Every point in a match falls into one of four groups. Earned: points your team wins with kills, aces, and blocks. Free: points you get from opponent errors. Given: points you lose on your own errors. Oppo Earned: points your opponent wins with kills, aces, and blocks. Vantage sorts every point for you, so you know whether you're getting beat or beating yourself.
                </p>
              </div>

              {/* ── Feature Card: Run Bar Indicator ── */}
              <div className={`${WIDE_CARD} mt-8`}>
                <p className="text-[16px] sm:text-xl sm:leading-none font-black uppercase leading-none tracking-[0.15em] mb-3 text-white">
                  RUN BAR INDICATOR
                </p>
                <img loading="lazy" width="1130" height="244" src="/screenshots/RunBar.png" alt="Run Bar Indicator" className="w-full rounded-xl" />

                <p className="text-sm sm:text-lg text-slate-400 mt-3">
                  See momentum shift in real time. The Run Bar Indicator tracks every point of the set visually — color-coded by team — so you can instantly spot scoring runs, identify which rotations are leaking points, and know when to call a timeout before a run gets out of hand.
                </p>
              </div>

              {/* ── Feature Card: HUD Stats — Team + Player ── */}
              <div className={`${WIDE_CARD} mt-8`}>
                <p className="text-[16px] sm:text-xl sm:leading-none font-black uppercase leading-none tracking-[0.15em] mb-3 text-white">
                  LIVE TEAM & PLAYER STATS IN HUD
                </p>
                <p className="text-sm sm:text-lg text-slate-400 mb-3">
                  Keep your finger on the pulse of every player and the team as a whole — without breaking your tracking rhythm. Stay in the play and get a sense of how the team and your players are performing!
                </p>
                <img loading="lazy" width="880" height="72" src="/screenshots/Live Team Stats.png" alt="Live team stats HUD" className="w-full rounded-xl" />
                <p className="text-sm sm:text-lg text-slate-400 mt-3 mb-3">
                  The live team stats are neatly kept on the Run Bar so the user can always have a sense of how the entire line is performing.
                </p>
                <img loading="lazy" width="1104" height="208" src="/screenshots/Live Player Stats.png" alt="Live player stats HUD" className="w-full rounded-xl" />
                <p className="text-sm sm:text-lg text-slate-400 mt-3">
                  Additionally, Vantage Point provides all players' stats on the court so you can make substitutions and in-game adjustments backed by real numbers, not gut feel.
                </p>
              </div>

              <div className={`${WIDE_CARD} mt-8`}>
                <p className="text-[16px] sm:text-xl sm:leading-none font-black uppercase leading-none tracking-[0.15em] mb-3 text-white">
                  SET WIN PROBABILITY
                </p>
                <img loading="lazy" width="2230" height="736" src="/screenshots/Win Prob.png" alt="Set Win Probability" className="w-full rounded-xl" />

                <p className="text-sm sm:text-lg text-slate-400 mt-3">
                  After every rally, Vantage recalculates your team's probability of winning the set — powered by your historical serve receive win percentage, serve point win percentage, and live score differential. Watch the needle move in real time and know exactly when momentum is on your side.
                </p>
              </div>

              {/* ── Feature Card: Serve Stat Detail ── */}
              <div className={`${WIDE_CARD} mt-8`}>
                <p className="text-[16px] sm:text-xl sm:leading-none font-black uppercase leading-none tracking-[0.15em] mb-3 text-white">
                  SERVE STAT DETAIL
                </p>
                <div className="flex flex-col gap-2">
                  <img loading="lazy" width="958" height="105" src="/screenshots/Serve Type.png" alt="Serve type selection" className="w-full rounded-xl" />
                  <img loading="lazy" width="964" height="94" src="/screenshots/Serve Error.png" alt="Serve error classification" className="w-full rounded-xl" />
                </div>

                <p className="text-sm sm:text-lg text-slate-400 mt-3">
                  Every serve tells a story. Before logging a serve, Vantage prompts you to tag it as a Float or Top — and if it's an error, one more tap specifies whether it went out of bounds, hit the net, or was a foot fault. Over time, these details reveal which serve type earns your team the most aces and exactly where errors are coming from.
                </p>
              </div>

              {/* ── Feature Card: Serve Placement Map ── */}
              <div className={`${WIDE_CARD} mt-8`}>
                <p className="text-[16px] sm:text-xl sm:leading-none font-black uppercase leading-none tracking-[0.15em] mb-3 text-white">
                  SERVE PLACEMENT MAP
                </p>
                <img loading="lazy" width="1952" height="1554" src="/screenshots/Service Grid.png" alt="Serve Placement Map" className="w-full rounded-xl" />

                <p className="text-sm sm:text-lg text-slate-400 mt-3">
                  After tagging a serve, tap anywhere on the court grid to mark exactly where it landed. Over time, the placement map reveals which zones a player targets most, where they're finding aces, and — critically — which zones of the opponent's court are receiving the ball poorly. Use it to expose weaknesses and put your best servers in position to attack them.
                </p>
              </div>

              {/* ── Feature Card: IS/OOS & Free Ball/Transition by Rotation ── */}
              <div className={`${WIDE_CARD} mt-8`}>
                <p className="text-[16px] sm:text-xl sm:leading-none font-black uppercase leading-none tracking-[0.15em] mb-3 text-white">
                  IN / OUT OF SYSTEM BY ROTATION
                </p>
                <img loading="lazy" width="2238" height="786" src="/screenshots/In vs Out of System.png" alt="In vs Out of System by Rotation" className="w-full rounded-xl" />

                <p className="text-sm sm:text-lg text-slate-400 mt-3">
                  Not all opportunities are equal. Vantage breaks down kill percentage by system state — In System when the pass is clean, Out of System when your team is scrambling, and separately tracks Free Ball and Transition kill rates — for every rotation. See which rotations hold up under pressure and which collapse when the pass breaks down, so you can build smarter lineups and target practice exactly where it counts.
                </p>
              </div>

              {/* ── Feature Card: Attack Detail — Kill Type & Errors ── */}
              <div className={`${WIDE_CARD} mt-8`}>
                <p className="text-[16px] sm:text-xl sm:leading-none font-black uppercase leading-none tracking-[0.15em] mb-3 text-white">
                  ATTACK DETAIL — KILL TYPE &amp; ERRORS
                </p>
                <div className="flex flex-col gap-2">
                  <img loading="lazy" width="960" height="188" src="/screenshots/Kill Details.png" alt="Kill type detail" className="w-full rounded-xl" />
                  <img loading="lazy" width="984" height="130" src="/screenshots/Attack Error.png" alt="Attack error classification" className="w-full rounded-xl" />
                </div>

                <p className="text-sm sm:text-lg text-slate-400 mt-3">
                  Every kill and every error gets tagged. When a player puts the ball away, Vantage lets you log exactly how — a pure swing, a tool off the block, a tip or roll shot, a back row attack, a touch kill, or putting away an overpass. On the error side, tag whether it went out of bounds, hit the net, got blocked, or was a back-row attack violation. Over a season, this reveals each hitter's tendencies and shows coaches exactly where efficiency is being left on the court.
                </p>
              </div>
              {/* ── Feature Card: VER ── */}
              <div className={`${WIDE_CARD} mt-8`}>
                <p className="text-[16px] sm:text-xl sm:leading-none font-black uppercase leading-none tracking-[0.15em] mb-3 text-white">
                  VANTAGE EFFICIENCY RATING (VER)
                </p>
                <img loading="lazy" width="1952" height="832" src="/screenshots/VER.png" alt="Vantage Efficiency Rating" className="w-full rounded-xl" />

                <p className="text-sm sm:text-lg text-slate-400 mt-3">
                  VER is Vantage's composite efficiency metric — a single number that captures how much a player contributes per set played. Kills, aces, blocks, digs, assists, and passing all earn points. Errors cost them. The result is position-adjusted so liberos and defensive specialists can be evaluated fairly alongside attackers. Track VER across a season to identify your most valuable contributors and spot efficiency trends before they show up in the box score.
                </p>
              </div>
              {/* ── Feature Card: Detailed Timeout Screen ── */}
              <div className={`${WIDE_CARD} mt-8`}>
                <p className="text-[16px] sm:text-xl sm:leading-none font-black uppercase leading-none tracking-[0.15em] mb-3 text-white">
                  DETAILED TIMEOUT SCREEN
                </p>
                <img loading="lazy" width="3448" height="1804" src="/screenshots/Timeout Screen.png" alt="Live timeout screen with set and match stats, last 10 points, win probability and a 60-second countdown" className="w-full rounded-xl" />

                <p className="text-sm sm:text-lg text-slate-400 mt-3">
                  The moment you call a timeout, Vantage pulls up a full analytics overlay. The left panel gives you instant access to eleven stat tabs — Scoring, Insights, Trends, Serving, Passing, Attacking, Blocking, Defense, VER, Compare, and Opponent — with a SET/MATCH scope toggle and a live score timeline at the bottom. The right panel surfaces what matters most: current score, set win probability, last ten points broken down by type, a win probability trend, rotation SO%/SP%, and an error leader flag. A 60-second countdown ring keeps you on pace, and a built-in court whiteboard lets you draw up a play before you hit Resume.
                </p>
              </div>

              {/* ── Feature Card: Real-Time Win Factors ── */}
              <div className={`${WIDE_CARD} mt-8`}>
                <p className="text-[16px] sm:text-xl sm:leading-none font-black uppercase leading-none tracking-[0.15em] mb-3 text-white">
                  REAL-TIME WIN FACTORS
                </p>
                <img loading="lazy" width="2228" height="1106" src="/screenshots/Insights.png" alt="Real-Time Win Factors" className="w-full rounded-xl" />

                <p className="text-sm sm:text-lg text-slate-400 mt-3">
                  Vantage continuously compares your live match stats to your season's historical win and loss averages. Twelve key metrics are ranked by win factor — the percentage of your win/loss gap that stat accounts for. Green means you're at win-level performance right now; amber means you're close; red means this metric is tracking closer to your loss average and needs attention. Open it during any timeout to instantly know where to focus.
                </p>
              </div>

              {/* ── Feature Card: Records Tracker ── */}
              <div className={`${WIDE_CARD} mt-8`}>
                <p className="text-[16px] sm:text-xl sm:leading-none font-black uppercase leading-none tracking-[0.15em] mb-3 text-white">
                  INDIVIDUAL, TEAM &amp; PROGRAM RECORDS
                </p>
                <div className="flex flex-col gap-2">
                  <img loading="lazy" width="2266" height="1604" src="/screenshots/Team Records 1.png" alt="Team Records tracker" className="w-full rounded-xl" />
                  <img loading="lazy" width="2272" height="1450" src="/screenshots/Team Records 2.png" alt="Team Records detail" className="w-full rounded-xl" />
                </div>

                <p className="text-sm sm:text-lg text-slate-400 mt-3">
                  Vantage tracks records at every level — individual player personal bests, single-match and single-set team records, and all-time program milestones — all updated in real time as the match unfolds. The moment a player threatens a personal record or a team stat crosses into historic territory, Vantage flags it so you never miss a milestone. Every match, every set, every stat is automatically benchmarked against your program's full history.
                </p>
              </div>

              {/* ── Feature Card: Teams Page ── */}
              <div className={`${WIDE_CARD} mt-8`}>
                <p className="text-[16px] sm:text-xl sm:leading-none font-black uppercase leading-none tracking-[0.15em] mb-3 text-white">
                  THE TEAMS PAGE
                </p>
                <img loading="lazy" width="2280" height="762" src="/screenshots/Teams Page.png" alt="Teams page" className="w-full rounded-xl" />

                <p className="text-sm sm:text-lg text-slate-400 mt-3">
                  Your Teams page is your program's home base. Set up any school, club, or organization with colors and logo, then build out your roster with full player profile cards — position, jersey number, season stats, and VER rating all in one view. The Lineups tab lets you save lineups and set custom serve receive formations for each of your six rotations. The Schedule tab keeps your season's matches in one place. The Practice tab logs serve tracker sessions, serve receive ratings, and practice game scores. And the All-Time Roster preserves every player across every season you've tracked.
                </p>
              </div>

              {/* ── FAQ ── */}
              <div className={`${WIDE_CARD} mt-8`} id="faq-section">
                <p className="text-[16px] sm:text-xl sm:leading-none font-black uppercase leading-none tracking-[0.15em] mb-3 text-white">
                  FREQUENTLY ASKED QUESTIONS
                </p>
                <div className="space-y-2.5">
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
                    <div key={q} className="rounded-xl border border-slate-700 bg-slate-800/40 px-4 py-3">
                      <p className="text-sm sm:text-lg font-bold text-white">{q}</p>
                      <p className="text-sm sm:text-lg text-slate-400 mt-1">{a}</p>
                    </div>
                  ))}
                </div>
              </div>

              <h2
                className="text-[36.8px] font-black uppercase leading-none tracking-[0.15em] text-center mt-8"
                style={{ color: '#ffffff' }}
              >
                AND MUCH MORE...!
              </h2>
              <p className="text-sm text-slate-400 text-center mt-6">
                Start your free trial — no credit card required.
              </p>
              <button
                onClick={startTrial}
                className="relative overflow-hidden w-full rounded-2xl bg-primary py-4 text-[18.4px] leading-none font-black text-white tracking-wide active:scale-[0.97] transition-transform btn-shimmer mt-2"
              >
                START FREE TRIAL
              </button>
              <button
                onClick={() => { window.scrollTo(0, 0); setShowForm(true); }}
                className="w-full rounded-2xl border border-slate-700 bg-slate-800/40 py-3 text-sm font-bold text-slate-400 tracking-wide active:scale-[0.97] transition-transform mb-12"
              >
                Already have an account? Log in
              </button>
              <p className="text-center text-sm rounded-xl px-4 py-2" style={{ color: '#fbbf24', border: '1px solid rgba(232,83,11,0.5)', background: 'rgba(232,83,11,0.1)' }}>
                Experiencing technical difficulties?{' '}
                <a href="mailto:vantagevb@gmail.com" className="underline font-bold">vantagevb@gmail.com</a>
              </p>
            </>
          ) : (
            <div className="w-full flex flex-col gap-4 animate-slide-up-fade">
              <input
                type="email"
                inputMode="email"
                autoComplete="email"
                autoFocus
                placeholder="Email"
                value={email}
                disabled={loading}
                onChange={e => { setEmail(e.target.value); setError(''); setForgotSent(false); }}
                onKeyDown={e => e.key === 'Enter' && passRef.current?.focus()}
                className={inp}
              />
              <PasswordInput
                ref={passRef}
                autoComplete="current-password"
                placeholder="Password"
                value={password}
                disabled={loading}
                onChange={e => { setPassword(e.target.value); setError(''); }}
                onKeyDown={e => e.key === 'Enter' && handleLogin()}
                className={inp}
              />

              <TurnstileWidget ref={turnstileRef} onToken={setCaptchaToken} />

              {error      && <p className="text-sm text-red-400 text-center -mt-1">{error}</p>}
              {forgotSent && <p className="text-sm text-emerald-400 text-center -mt-1">Reset link sent — check your email</p>}

              <button
                onClick={handleLogin}
                disabled={loading || (CAPTCHA_REQUIRED && !captchaToken)}
                className="w-full rounded-2xl bg-primary py-5 text-lg font-black text-white tracking-wide active:scale-[0.97] transition-transform disabled:opacity-50"
              >
                {loading ? 'Signing in…' : 'Log In'}
              </button>

              <div className="flex justify-between -mt-1">
                <button
                  onClick={() => { setShowForm(false); setError(''); setForgotSent(false); setEmail(''); setPassword(''); }}
                  className="text-sm text-slate-500 hover:text-slate-300 transition-colors"
                >
                  ← Back
                </button>
                <button
                  onClick={handleForgot}
                  disabled={CAPTCHA_REQUIRED && !captchaToken}
                  className="text-sm text-slate-500 hover:text-slate-300 transition-colors disabled:opacity-50"
                >
                  Forgot password?
                </button>
              </div>
            </div>
          )}
        </div>

        </div>{/* end brandmark */}

      </div>
    </div>
  );
}
