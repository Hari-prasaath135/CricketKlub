import type {
  BallEventDto,
  LineupSummary,
  MatchSummary,
  PlayerBatterStat,
  PlayerBowlerStat,
} from './index.js';

export const TEAM_SQUADS: Record<string, string[]> = {
  'Mumbai Meteors': [
    'Aarav Kulkarni', 'Kabir Sharma', 'Dev Patel', 'Rohan Nair', 'Ishaan Verma',
    'Siddharth Rao', 'Nikhil Joshi', 'Tanmay Deshmukh', 'Varun Menon', 'Aditya Kapoor', 'Kunal Bansal',
  ],
  'Bengaluru Bolts': [
    'Vikram Gowda', 'Arjun Reddy', 'Pranav Hegde', 'Karthik Shetty', 'Mehul Sinha',
    'Rishi Bhat', 'Sameer Khan', 'Harsh Malhotra', 'Deepak Mishra', 'Tarun Pillai', 'Akash Jain',
  ],
  'Chennai Comets': [
    'Surya Narayanan', 'Karthik Subramanian', 'Vignesh Rajan', 'Praveen Balasubramanian', 'Ashwin Iyer',
    'Dinesh Krishnan', 'Senthil Kumar', 'Naveen Sundaram', 'Arvind Murthy', 'Manoj Shankar', 'Balaji Venkat',
  ],
  'Delhi Dynamos': [
    'Rishabh Khanna', 'Yash Chopra', 'Nitin Arora', 'Karan Bhatia', 'Ankit Sethi',
    'Tushar Grover', 'Mayank Tyagi', 'Sahil Kaushik', 'Dhruv Ahlawat', 'Piyush Chawla', 'Raghav Jindal',
  ],
  'Kolkata Kings': [
    'Sourav Banerjee', 'Arijit Chatterjee', 'Subham Ghosh', 'Ritwik Sen', 'Sayan Dutta',
    'Debjit Roy', 'Anirban Mukherjee', 'Arnab Chakraborty', 'Koushik Bose', 'Pritam Saha', 'Suman Das',
  ],
  'Hyderabad Hawks': [
    'Sai Teja', 'Chaitanya Varma', 'Harsha Goud', 'Abhinav Rao', 'Vamshi Krishna',
    'Nikhil Naidu', 'Srinivas Raju', 'Pavan Reddy', 'Kiran Babu', 'Rohit Sharma', 'Akhil Yadav',
  ],
  'Punjab Panthers': [
    'Harpreet Gill', 'Gurpreet Sandhu', 'Mandeep Brar', 'Navjot Dhillon', 'Simranjeet Kaur',
    'Amritpal Singh', 'Jaspreet Bajwa', 'Sukhdeep Kang', 'Ravinder Grewal', 'Lakhbir Mann', 'Taranjit Aulakh',
  ],
  'Jaipur Jaguars': [
    'Mahendra Rathore', 'Yuvraj Shekhawat', 'Devendra Chouhan', 'Bhupendra Solanki', 'Lokesh Meena',
    'Narendra Kachhwaha', 'Gajendra Gehlot', 'Vikash Tanwar', 'Pankaj Sisodia', 'Hemant Bhati', 'Rajesh Kumawat',
  ],
  'Gujarat Giants': [
    'Parthiv Desai', 'Hardik Trivedi', 'Chirag Solanki', 'Krunal Parmar', 'Meet Mehta',
    'Jayesh Gohil', 'Riken Vyas', 'Darshan Thakor', 'Shubham Barot', 'Umesh Jadeja', 'Vatsal Bhatt',
  ],
  'Lucknow Lions': [
    'Ayush Tiwari', 'Shubhankar Mishra', 'Prashant Shukla', 'Anshul Dubey', 'Vipul Srivastava',
    'Rajat Bajpai', 'Gaurav Dwivedi', 'Keshav Tripathi', 'Abhishek Awasthi', 'Sagar Pandey', 'Mohit Verma',
  ],
  'Pune Pioneers': [
    'Ruturaj Joshi', 'Omkar Kale', 'Sanket Patil', 'Tejas Gokhale', 'Suyash Pawar',
    'Prathamesh Sawant', 'Mandar Bhosale', 'Chinmay Shinde', 'Swapnil Kulkarni', 'Yashwant More', 'Akshay Jadhav',
  ],
  'Kochi Knights': [
    'Sanju Thomas', 'Basil Mathew', 'Vishnu Nair', 'Rohan Kurian', 'Alen George',
    'Midhun Joseph', 'Ajith Menon', 'Nithin Antony', 'Sreejith Warrier', 'Jithin Jacob', 'Kiran Varghese',
  ],
};

function getSquad(teamName: string): string[] {
  const known = TEAM_SQUADS[teamName];
  if (known) return known;
  const prefix = teamName.split(' ')[0] ?? 'Team';
  return Array.from({ length: 11 }, (_, i) => `${prefix} Player ${i + 1}`);
}

function rotateSquadOrder(squad: string[], seed: number): string[] {
  const shift = Math.abs(seed) % squad.length;
  if (shift === 0) return squad;
  return [...squad.slice(shift), ...squad.slice(0, shift)];
}

function formatBallsAsOvers(legalBalls: number): string {
  return `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`;
}

export interface ProjectedMatchData {
  enrichedBalls: BallEventDto[];
  lineup: LineupSummary;
  tossWinner: string;
  topBatter: PlayerBatterStat | null;
  highestOverRuns: number | null;
  lowestOverRuns: number | null;
}

/**
 * Deterministically maps realistic player names and mini-scorecard stats onto
 * the current cycle's server-computed deliveries. Team totals always stay
 * strictly authoritative from the backend.
 */
export function projectMatchPlayers(
  match: Pick<
    MatchSummary,
    'currentCycleId' | 'cycleNumber' | 'teamA' | 'teamB' | 'battingTeam' | 'bowlingTeam' | 'score'
  > | null,
  balls: BallEventDto[],
): ProjectedMatchData {
  if (!match) {
    return {
      enrichedBalls: balls,
      lineup: {
        striker: null,
        nonStriker: null,
        bowler: null,
        batters: [],
        bowlers: [],
      },
      tossWinner: '',
      topBatter: null,
      highestOverRuns: null,
      lowestOverRuns: null,
    };
  }

  const cycleBalls = [...balls]
    .filter((b) => b.cycleId === match.currentCycleId)
    .sort((a, b) => a.seq - b.seq);

  const tossWinner = match.cycleNumber % 2 === 1 ? match.teamA : match.teamB;

  const currentInningsBalls = cycleBalls.filter(
    (b) => b.innings === match.score.innings,
  );

  const batSquad = rotateSquadOrder(
    getSquad(match.battingTeam),
    match.cycleNumber + match.score.innings,
  );
  const bowlSquad = rotateSquadOrder(
    getSquad(match.bowlingTeam).slice(5),
    match.cycleNumber,
  );

  const batters: PlayerBatterStat[] = batSquad.map((name) => ({
    name,
    runs: 0,
    balls: 0,
    fours: 0,
    sixes: 0,
    out: false,
    dismissalText: null,
  }));

  const bowlers: Array<PlayerBowlerStat & { rawName: string }> = bowlSquad.map(
    (name) => ({
      name,
      rawName: name,
      legalBalls: 0,
      overs: '0.0',
      runsConceded: 0,
      wickets: 0,
    }),
  );

  let strikerIdx = 0;
  let nonStrikerIdx = 1;
  let nextBatterIdx = 2;
  let bowlerIdx = 0;

  const enrichedBySeq = new Map<number, BallEventDto>();
  const runsByOver = new Map<number, number>();
  let legalBallsSeen = 0;

  for (const ball of currentInningsBalls) {
    const striker = batters[strikerIdx];
    const nonStriker = batters[nonStrikerIdx];
    const bowler = bowlers[bowlerIdx];

    const strikerName = striker?.name ?? 'Batter';
    const nonStrikerName = nonStriker?.name ?? 'Partner';
    const bowlerName = bowler?.name ?? 'Bowler';

    if (striker) {
      striker.runs += ball.delivery.batterRuns;
      if (ball.delivery.extraType !== 'WIDE') striker.balls += 1;
      if (ball.delivery.batterRuns === 4) striker.fours += 1;
      if (ball.delivery.batterRuns === 6) striker.sixes += 1;
    }

    if (bowler) {
      const charged =
        ball.delivery.extraType === 'BYE' || ball.delivery.extraType === 'LEG_BYE'
          ? 0
          : ball.delivery.batterRuns + ball.delivery.extraRuns;
      bowler.runsConceded += charged;
      if (ball.delivery.isLegal) bowler.legalBalls += 1;
      bowler.overs = formatBallsAsOvers(bowler.legalBalls);
      if (ball.delivery.wicket && ball.delivery.dismissalType !== 'RUN_OUT') {
        bowler.wickets += 1;
      }
    }

    let dismissedPlayerName: string | null = null;
    if (ball.delivery.wicket && striker) {
      dismissedPlayerName = striker.name;
      striker.out = true;
      striker.dismissalText =
        ball.delivery.dismissalType === 'RUN_OUT'
          ? 'run out'
          : `${ball.delivery.dismissalType.toLowerCase()} b ${bowlerName}`;
      if (nextBatterIdx < batters.length) {
        strikerIdx = nextBatterIdx;
        nextBatterIdx += 1;
      }
    }

    const ballTotal = ball.delivery.batterRuns + ball.delivery.extraRuns;
    runsByOver.set(ball.overNumber, (runsByOver.get(ball.overNumber) ?? 0) + ballTotal);

    const strikeRuns =
      ball.delivery.extraType === 'WIDE' || ball.delivery.extraType === 'NO_BALL'
        ? ball.delivery.batterRuns + Math.max(0, ball.delivery.extraRuns - 1)
        : ballTotal;
    if (strikeRuns % 2 === 1) {
      const tmp = strikerIdx;
      strikerIdx = nonStrikerIdx;
      nonStrikerIdx = tmp;
    }

    if (ball.delivery.isLegal) {
      legalBallsSeen += 1;
      if (legalBallsSeen % 6 === 0) {
        const tmp = strikerIdx;
        strikerIdx = nonStrikerIdx;
        nonStrikerIdx = tmp;
        bowlerIdx = (bowlerIdx + 1) % bowlers.length;
      }
    }

    enrichedBySeq.set(ball.seq, {
      ...ball,
      strikerName: ball.strikerName ?? strikerName,
      nonStrikerName: ball.nonStrikerName ?? nonStrikerName,
      bowlerName: ball.bowlerName ?? bowlerName,
      dismissedPlayerName: ball.dismissedPlayerName ?? dismissedPlayerName,
    });
  }

  const enrichedBalls = balls.map((b) => enrichedBySeq.get(b.seq) ?? b);

  const activeBatters = batters.filter(
    (b, idx) => b.balls > 0 || b.out || idx === strikerIdx || idx === nonStrikerIdx,
  );
  const activeBowlers: PlayerBowlerStat[] = bowlers
    .filter((b, idx) => b.legalBalls > 0 || b.runsConceded > 0 || idx === bowlerIdx)
    .map(({ rawName: _rawName, ...rest }) => rest);

  const topBatter =
    activeBatters.length > 0
      ? [...activeBatters].sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0]
      : null;

  const overTotals = [...runsByOver.values()];
  const highestOverRuns = overTotals.length > 0 ? Math.max(...overTotals) : null;
  const lowestOverRuns = overTotals.length > 0 ? Math.min(...overTotals) : null;

  return {
    enrichedBalls,
    lineup: {
      striker: batters[strikerIdx] ?? null,
      nonStriker: batters[nonStrikerIdx] ?? null,
      bowler: bowlers[bowlerIdx]
        ? {
            name: bowlers[bowlerIdx].name,
            legalBalls: bowlers[bowlerIdx].legalBalls,
            overs: bowlers[bowlerIdx].overs,
            runsConceded: bowlers[bowlerIdx].runsConceded,
            wickets: bowlers[bowlerIdx].wickets,
          }
        : null,
      batters: activeBatters,
      bowlers: activeBowlers,
    },
    tossWinner,
    topBatter,
    highestOverRuns,
    lowestOverRuns,
  };
}
