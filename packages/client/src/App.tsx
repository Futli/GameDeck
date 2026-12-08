import { Lobby } from './components/Lobby';
import { RoomScreen } from './components/RoomScreen';
import { useT } from './i18n';
import { useClientState } from './lib/store';

export function App() {
  const room = useClientState((s) => s.room);
  const connected = useClientState((s) => s.connected);
  const notice = useClientState((s) => s.notice);
  const telegramRequired = useClientState((s) => s.telegramRequired);
  const telegramAppUrl = useClientState((s) => s.telegramAppUrl);
  const t = useT();

  if (telegramRequired) {
    return (
      <div className="app">
        <main className="tg-gate">
          <h1>{t.app.telegramOnlyTitle}</h1>
          <p className="muted">{t.app.telegramOnlyBody}</p>
          {telegramAppUrl && (
            <a className="btn-link primary big" href={telegramAppUrl} target="_blank" rel="noopener noreferrer">
              {t.app.telegramOnlyOpen}
            </a>
          )}
        </main>
      </div>
    );
  }

  return (
    <div className="app">
      {!connected && <div className="banner">{t.app.connecting}</div>}
      {room ? <RoomScreen room={room} /> : <Lobby />}
      {/* key: новое сообщение появляется заново, а не подменяет текст в уже висящем. */}
      {notice && (
        <div className="notice" key={notice} role="status">
          {notice}
        </div>
      )}
    </div>
  );
}
