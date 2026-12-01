import { TeamLogo } from './TeamLogo';
import { useOpponentLogos, logoFor } from '../../utils/opponentLogos';

// Opponent logo looked up by name (nothing shown if they have no logo).
export function OppLogo({ name, className = '' }) {
  const map = useOpponentLogos();
  return <TeamLogo src={logoFor(map, name)} className={className} />;
}
