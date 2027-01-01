// Feature copy and pictures for the home page (LoginPage.jsx).

// The five shown big on the page.
export const TOP_FEATURES = [
  {
    title: "Know what to work on first",
    text: "Vantage finds the stats that separate your wins from your losses and gives you a mark to hit for each one. The top card tells you where to start.",
    img: { src: "/screenshots/Insights.png", w: 1960, h: 1550, alt: "Real-Time Win Factors" },
  },
  {
    title: "Answers before the timeout ends",
    text: "Call a timeout and see the score, your chance to win the set, the last 10 points and your next server, with a 60-second countdown.",
    img: { src: "/screenshots/Timeout Screen.png", w: 2560, h: 1600, alt: "Live timeout screen with set and match stats, last 10 points, win probability and a 60-second countdown" },
  },
  {
    title: "Getting beat, or beating yourself?",
    text: "Every point is sorted for you: points you earned, points they gave you, points you gave away and points they earned.",
    img: { src: "/screenshots/point-groups.png", w: 1952, h: 1029, alt: "Point Distribution: Earned, Free, Given and Oppo Earned" },
  },
  {
    title: "See where your hitters score",
    text: "Tap where the ball was hit and where it landed. Over a season, you see where each hitter scores and where they miss.",
    img: { src: "/screenshots/Kill Details.png", w: 2000, h: 1416, alt: "Kill type detail" },
  },
  {
    title: "Build your program's history",
    text: "Player, team and program records are kept for you, and Vantage flags it when someone gets close to breaking one.",
    img: { src: "/screenshots/Team Records 1.png", w: 2266, h: 1604, alt: "Team Records tracker" },
  },
];

// Behind "See all features".
export const MORE_FEATURES = [
  {
    title: "Vantage Point: live stat tracking",
    imgs: [],
    text: [
      "Vantage Point (VP) allows you to seamlessly track every aspect on the court. Tag each kill, ace, block, and dig with more detail than ever. As data is logged, Vantage provides you Immediate Impact Analytics to make the most informed coaching decisions.",
    ],
  },
  {
    title: "Opponent scoring bar",
    imgs: [{ src: "/screenshots/OppoBar.png", w: 300, h: 1458, alt: "Opponent Scoring Bar" }],
    text: [
      "Track how your opponent scores. How does your opponent score their points? The Opponent Scoring Bar vertically integrates to the right side of the screen, allowing the user to define if an opponent won the point by Kill, Serving Error, Attacking Error, Ball Handling Error, Net/Under Violation, or Rotation Overlapping Violation. Additionally, the app intuitively awards the opponent an ACE when the home team obtains a 0 rating in serve receive. Now coaches can see which points their team Earned, which were Free from opponent errors, which they Gave away, and which the opponent Earned.",
    ],
  },
  {
    title: "Run bar",
    imgs: [{ src: "/screenshots/RunBar.png", w: 1130, h: 244, alt: "Run Bar Indicator" }],
    text: [
      "See momentum shift in real time. The Run Bar Indicator tracks every point of the set visually — color-coded by team — so you can instantly spot scoring runs, identify which rotations are leaking points, and know when to call a timeout before a run gets out of hand.",
    ],
  },
  {
    title: "Live team and player stats",
    imgs: [{ src: "/screenshots/Live Team Stats.png", w: 900, h: 62, alt: "Live team stats HUD" }, { src: "/screenshots/Live Player Stats.png", w: 1104, h: 208, alt: "Live player stats HUD" }],
    text: [
      "Keep your finger on the pulse of every player and the team as a whole — without breaking your tracking rhythm. Stay in the play and get a sense of how the team and your players are performing!",
      "The live team stats are neatly kept on the Run Bar so the user can always have a sense of how the entire line is performing.",
      "Additionally, Vantage Point provides all players' stats on the court so you can make substitutions and in-game adjustments backed by real numbers, not gut feel.",
    ],
  },
  {
    title: "Set win probability",
    imgs: [{ src: "/screenshots/Win Prob.png", w: 1952, h: 702, alt: "Set Win Probability" }],
    text: [
      "After every rally, Vantage recalculates your team's probability of winning the set — powered by your historical serve receive win percentage, serve point win percentage, and live score differential. Watch the needle move in real time and know exactly when momentum is on your side.",
    ],
  },
  {
    title: "Serve detail",
    imgs: [{ src: "/screenshots/Serve Type.png", w: 958, h: 105, alt: "Serve type selection" }, { src: "/screenshots/Serve Error.png", w: 964, h: 94, alt: "Serve error classification" }],
    text: [
      "Every serve tells a story. Before logging a serve, Vantage prompts you to tag it as a Float or Top — and if it's an error, one more tap specifies whether it went out of bounds, hit the net, or was a foot fault. Over time, these details reveal which serve type earns your team the most aces and exactly where errors are coming from.",
    ],
  },
  {
    title: "Serve placement map",
    imgs: [{ src: "/screenshots/Service Grid.png", w: 1952, h: 1554, alt: "Serve Placement Map" }],
    text: [
      "After tagging a serve, tap anywhere on the court grid to mark exactly where it landed. Over time, the placement map reveals which zones a player targets most, where they're finding aces, and — critically — which zones of the opponent's court are receiving the ball poorly. Use it to expose weaknesses and put your best servers in position to attack them.",
    ],
  },
  {
    title: "In and out of system by rotation",
    imgs: [{ src: "/screenshots/In vs Out of System.png", w: 1952, h: 488, alt: "In vs Out of System by Rotation" }],
    text: [
      "Not all opportunities are equal. Vantage breaks down kill percentage by system state — In System when the pass is clean, Out of System when your team is scrambling, and separately tracks Free Ball and Transition kill rates — for every rotation. See which rotations hold up under pressure and which collapse when the pass breaks down, so you can build smarter lineups and target practice exactly where it counts.",
    ],
  },
  {
    title: "Kill types and attack errors",
    imgs: [{ src: "/screenshots/Attack Error.png", w: 2120, h: 1400, alt: "Attack error classification" }],
    text: [
      "Every kill and every error gets tagged. When a player puts the ball away, Vantage lets you log exactly how — a pure swing, a tool off the block, a tip or roll shot, a back row attack, a touch kill, or putting away an overpass. On the error side, tag whether it went out of bounds, hit the net, got blocked, or was a back-row attack violation. Over a season, this reveals each hitter's tendencies and shows coaches exactly where efficiency is being left on the court.",
    ],
  },
  {
    title: "Vantage Efficiency Rating (VER)",
    imgs: [{ src: "/screenshots/VER.png", w: 1952, h: 832, alt: "Vantage Efficiency Rating" }],
    text: [
      "VER is Vantage's composite efficiency metric — a single number that captures how much a player contributes per set played. Kills, aces, blocks, digs, assists, and passing all earn points. Errors cost them. The result is position-adjusted so liberos and defensive specialists can be evaluated fairly alongside attackers. Track VER across a season to identify your most valuable contributors and spot efficiency trends before they show up in the box score.",
    ],
  },
  {
    title: "Individual, team and program records",
    imgs: [{ src: "/screenshots/Team Records 2.png", w: 2272, h: 1450, alt: "Team Records detail" }],
    text: [
      "Vantage tracks records at every level — individual player personal bests, single-match and single-set team records, and all-time program milestones — all updated in real time as the match unfolds. The moment a player threatens a personal record or a team stat crosses into historic territory, Vantage flags it so you never miss a milestone. Every match, every set, every stat is automatically benchmarked against your program's full history.",
    ],
  },
  {
    title: "The Teams page",
    imgs: [{ src: "/screenshots/Teams Page.png", w: 1984, h: 838, alt: "Teams page" }],
    text: [
      "Your Teams page is your program's home base. Set up any school, club, or organization with colors and logo, then build out your roster with full player profile cards — position, jersey number, season stats, and VER rating all in one view. The Lineups tab lets you save lineups and set custom serve receive formations for each of your six rotations. The Schedule tab keeps your season's matches in one place. The Practice tab logs serve tracker sessions, serve receive ratings, and practice game scores. And the All-Time Roster preserves every player across every season you've tracked.",
    ],
  },
];
