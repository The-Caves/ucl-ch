// Preview eligibility mirrors the database's official minimum in both disciplines.
// This does not publish official ratings or alter rating calculations.
export const CSR_MIN_GAMES = 10;
export const csrEligible = (games) => games >= CSR_MIN_GAMES;
