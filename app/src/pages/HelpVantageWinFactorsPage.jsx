import { PageHeader } from '../components/layout/PageHeader';
import { SURFACE2 as BG, HelpStep as Step } from './helpTheme';
import { DiagFocusBox, DiagTrainCard } from './helpTrainDiagrams';

export function HelpVantageWinFactorsPage() {
  return (
    <div className="min-h-screen" style={{ background: BG }}>
      <PageHeader title="Reading Your Win Factors" backTo="" />
      <div className="p-4 space-y-8 max-w-lg mx-auto pb-12">

        <div className="bg-surface rounded-xl p-4 border border-slate-700 space-y-2">
          <p className="text-white font-semibold">What should we practice?</p>
          <p className="text-slate-400 text-sm leading-relaxed">
            Win Factors compares how your team plays in wins and in losses. It gives you a number to aim for in each skill, and shows your record when you reach it and when you don&apos;t.
          </p>
        </div>

        <div className="space-y-8">
          <Step number={1} title="Open the Insights tab"
            note="From the bottom nav tap Stats, then tap the Insights tab at the top. You need at least 2 wins and 2 losses. Use the Matches / Sets switch to compare sets won and lost instead." />

          <Step number={2} title="Start with the orange box"
            note="Work on this first names the strongest skill you missed in most of your last 5 matches. If nothing is slipping, the box is hidden.">
            <DiagFocusBox />
          </Step>

          <Step number={3} title="Read a skill card"
            note="Your mark is halfway between your average in wins and your average in losses. Hit it and Missed it show your win-loss record on each side of the mark. The ✓ and ✗ are your last 5 matches, newest on the right.">
            <DiagTrainCard />
          </Step>

          <Step number={4} title="Check the gap"
            note="Big gap means the skill looks very different in wins and losses. Some gap means a smaller difference. No clear gap means there is no difference to count on, so there is no mark to chase. Skills are ranked with the biggest gap first." />

          <Step number={5} title="Open Results, not causes"
            note="Stats like Sideout % and Kills / Set go up because you win rallies, so they always look important. They are kept in their own section. Tap it to open. For Sideout % and Serving Point %, tap How? to see how those points ended." />

          <Step number={6} title="Look for the small sample tag"
            note="It shows up when you hit or missed the mark in fewer than 5 matches. Treat those records as a hint until you have more matches." />
        </div>

        <div className="space-y-3">
          <p className="text-slate-400 text-xs font-semibold uppercase tracking-wider">Pro Tips</p>
          {[
            ['Pick one skill for the week', 'Build practice around the orange box, then see if you hit the mark in your next match.'],
            ['Remember who you played', 'This shows what goes along with winning, not proof of what causes it. Tough opponents can lower every number and beat you too.'],
            ['The other Insights screens look different', 'The timeout screen and the match summary compare one match to your averages in wins and losses, with labels like On track.'],
          ].map(([title, body]) => (
            <div key={title} className="flex gap-3">
              <span className="text-primary mt-0.5 shrink-0">›</span>
              <div>
                <span className="text-slate-300 text-sm font-semibold">{title}: </span>
                <span className="text-slate-400 text-sm">{body}</span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
