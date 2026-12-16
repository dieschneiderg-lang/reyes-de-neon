// PROVISIONAL: lo sustituye el agente dueño de esta pantalla.
import { TopBar } from '../../components';
import type { GameSetup } from '../../nav';
export function MatchScreen(_props: { game: GameSetup }) {
  return (
    <div class="app-shell">
      <TopBar title="MatchScreen" />
    </div>
  );
}
