// Raíz de la app: elige la pantalla según la ruta y gestiona el arranque
// (primer uso, enlace de sala «#sala=CODE», audio).
import { useEffect, useState } from 'preact/hooks';
import { parseRoomFromUrl } from '../net';
import { Toasts } from './components';
import { go, navSerial, route, type Route } from './nav';
import { BookScreen } from './screens/book';
import { HomeScreen } from './screens/home';
import { LobbyScreen } from './screens/lobby';
import { MatchScreen } from './screens/match';
import { OnboardingScreen } from './screens/onboarding';
import { PracticePlayScreen, PracticeScreen } from './screens/practice';
import { ProfileScreen } from './screens/profile';
import { ReviewScreen } from './screens/review';
import { SettingsScreen } from './screens/settings';
import { SquadScreen } from './screens/squad';
import { EndgameScreen, EndgamesListScreen, OpeningsScreen, TrainingScreen } from './screens/training';
import { installAudioHooks, profile, reducedMotion } from './services';

/** Código de sala que venía en el enlace con el que se abrió la app (se consume una vez). */
function takeRoomFromUrl(): string | null {
  try {
    const code = parseRoomFromUrl(window.location.href);
    if (code) {
      // Limpia el enlace para que recargar no vuelva a unirse a una sala vieja.
      window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
    }
    return code;
  } catch {
    return null;
  }
}

function Screen(props: { r: Route; serial: number }) {
  const r = props.r;
  switch (r.name) {
    case 'home':
      return <HomeScreen />;
    case 'lobby':
      return <LobbyScreen key={props.serial} mode={r.join ? 'join' : (r.mode ?? 'host')} join={r.join} />;
    case 'match':
      return <MatchScreen key={props.serial} game={r.game} />;
    case 'squad':
      return <SquadScreen />;
    case 'book':
      return <BookScreen />;
    case 'profile':
      return <ProfileScreen />;
    case 'settings':
      return <SettingsScreen />;
    case 'practice':
      return r.play ? <PracticePlayScreen key={props.serial} theme={r.play.theme} reviews={r.play.reviews} /> : <PracticeScreen />;
    case 'training':
      return <TrainingScreen />;
    case 'endgames':
      return r.id ? <EndgameScreen key={props.serial} id={r.id} review={r.review === true} /> : <EndgamesListScreen />;
    case 'openings':
      return <OpeningsScreen key={props.serial} tab={r.tab ?? 'train'} />;
    case 'review':
      return <ReviewScreen key={props.serial} game={r.game} />;
  }
}

export function App() {
  const [pendingRoom, setPendingRoom] = useState<string | null>(null);
  const [booted, setBooted] = useState(false);

  useEffect(() => {
    installAudioHooks();
    setPendingRoom(takeRoomFromUrl());
    setBooted(true);
    // Si llega otro enlace de sala con la app ya abierta.
    const onHash = (): void => {
      const code = takeRoomFromUrl();
      if (code && route.value.name !== 'match') go({ name: 'lobby', join: code });
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('reduced-motion', reducedMotion.value);
  }, [reducedMotion.value]);

  const needsOnboarding = !profile.value.tutorialSeen;

  // Tras el primer uso (o si no hace falta), entra a la sala del enlace.
  useEffect(() => {
    if (booted && !needsOnboarding && pendingRoom) {
      const code = pendingRoom;
      setPendingRoom(null);
      go({ name: 'lobby', join: code });
    }
  }, [booted, needsOnboarding, pendingRoom]);

  if (!booted) return null;

  return (
    <>
      {needsOnboarding ? <OnboardingScreen onDone={() => undefined} /> : <Screen r={route.value} serial={navSerial.value} />}
      <Toasts />
    </>
  );
}
