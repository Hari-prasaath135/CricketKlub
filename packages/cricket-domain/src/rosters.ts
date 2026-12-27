export interface SquadPlayer {
  name: string;
  role: 'BATTER' | 'ALL_ROUNDER' | 'BOWLER';
}

export interface TeamRoster {
  teamName: string;
  players: SquadPlayer[];
  /** Indices into `players` allowed to bowl overs */
  bowlerIndices: number[];
}

export const TEAM_ROSTERS: Record<string, TeamRoster> = {
  'Mumbai Meteors': {
    teamName: 'Mumbai Meteors',
    players: [
      { name: 'Aarav Kulkarni', role: 'BATTER' },
      { name: 'Kabir Sharma', role: 'BATTER' },
      { name: 'Dev Patel', role: 'BATTER' },
      { name: 'Rohan Nair', role: 'BATTER' },
      { name: 'Ishaan Verma', role: 'ALL_ROUNDER' },
      { name: 'Siddharth Rao', role: 'ALL_ROUNDER' },
      { name: 'Nikhil Joshi', role: 'BOWLER' },
      { name: 'Tanmay Deshmukh', role: 'BOWLER' },
      { name: 'Varun Menon', role: 'BOWLER' },
      { name: 'Aditya Kapoor', role: 'BOWLER' },
      { name: 'Kunal Bansal', role: 'BOWLER' },
    ],
    bowlerIndices: [6, 7, 8, 9, 10, 4, 5],
  },
  'Bengaluru Bolts': {
    teamName: 'Bengaluru Bolts',
    players: [
      { name: 'Vikram Gowda', role: 'BATTER' },
      { name: 'Arjun Reddy', role: 'BATTER' },
      { name: 'Pranav Hegde', role: 'BATTER' },
      { name: 'Karthik Shetty', role: 'BATTER' },
      { name: 'Mehul Sinha', role: 'ALL_ROUNDER' },
      { name: 'Rishi Bhat', role: 'ALL_ROUNDER' },
      { name: 'Sameer Khan', role: 'BOWLER' },
      { name: 'Harsh Malhotra', role: 'BOWLER' },
      { name: 'Deepak Mishra', role: 'BOWLER' },
      { name: 'Tarun Pillai', role: 'BOWLER' },
      { name: 'Akash Jain', role: 'BOWLER' },
    ],
    bowlerIndices: [6, 7, 8, 9, 10, 4, 5],
  },
};

export function getTeamRoster(teamName: string): TeamRoster {
  const existing = TEAM_ROSTERS[teamName];
  if (existing) return existing;
  // Deterministic fictional fallback for any custom team name
  const players: SquadPlayer[] = Array.from({ length: 11 }, (_, i) => ({
    name: `${teamName.split(' ')[0] ?? 'Team'} Player ${i + 1}`,
    role: i < 4 ? 'BATTER' : i < 6 ? 'ALL_ROUNDER' : 'BOWLER',
  }));
  return {
    teamName,
    players,
    bowlerIndices: [6, 7, 8, 9, 10, 4, 5],
  };
}
