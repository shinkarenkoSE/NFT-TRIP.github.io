import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { TonConnectButton, useTonConnectUI, useTonWallet } from "@tonconnect/ui-react";

interface Profile {
  telegramId: number;
  firstName: string;
  username?: string;
  walletAddress?: string;
  subscriptionVerified: boolean;
}

interface ApiError {
  error?: string;
}

function shortAddress(address: string): string {
  return `${address.slice(0, 6)}…${address.slice(-6)}`;
}

function authHeaders(): HeadersInit {
  return {
    "Content-Type": "application/json",
    Authorization: `tma ${window.Telegram?.WebApp.initData ?? ""}`
  };
}

async function readResponse<T>(response: Response): Promise<T> {
  const body = (await response.json()) as T & ApiError;
  if (!response.ok) {
    throw new Error(body.error ?? "Что-то пошло не так");
  }
  return body;
}

function LegalPage({ kind }: { kind: "terms" | "privacy" }) {
  const isTerms = kind === "terms";
  return (
    <main className="legal">
      <a href="/" className="back-link">
        ← NFT TRIP
      </a>
      <p className="eyebrow">{isTerms ? "УСЛОВИЯ" : "КОНФИДЕНЦИАЛЬНОСТЬ"}</p>
      <h1>{isTerms ? "Условия использования" : "Политика конфиденциальности"}</h1>
      <p>
        {isTerms
          ? "Это тестовая версия NFT TRIP. Она подключает кошелёк без доступа к приватным ключам и пока не проводит платежи, продажи или розыгрыши."
          : "NFT TRIP хранит Telegram ID, публичное имя, статус подписки и публичный адрес TON-кошелька. Приватные ключи и seed-фразы не запрашиваются и не сохраняются."}
      </p>
    </main>
  );
}

export default function App() {
  const wallet = useTonWallet();
  const [tonConnectUI] = useTonConnectUI();
  const attemptedProof = useRef<string | undefined>(undefined);
  const [profile, setProfile] = useState<Profile>();
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(true);
  const [binding, setBinding] = useState(false);

  const telegram = window.Telegram?.WebApp;
  const path = window.location.pathname;

  useEffect(() => {
    telegram?.ready();
    telegram?.expand();
  }, [telegram]);

  const loadProfile = useCallback(async () => {
    try {
      setError(undefined);
      const response = await fetch("/api/profile", { headers: authHeaders() });
      setProfile(await readResponse<Profile>(response));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Не удалось открыть профиль");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadProfile();
  }, [loadProfile]);

  useEffect(() => {
    if (!profile || profile.walletAddress) return;

    let cancelled = false;
    async function refreshPayload() {
      tonConnectUI.setConnectRequestParameters({ state: "loading" });
      try {
        const response = await fetch("/api/wallet/proof-payload", { headers: authHeaders() });
        const { payload } = await readResponse<{ payload: string }>(response);
        if (!cancelled) {
          tonConnectUI.setConnectRequestParameters({
            state: "ready",
            value: { tonProof: payload }
          });
        }
      } catch {
        if (!cancelled) tonConnectUI.setConnectRequestParameters(null);
      }
    }

    void refreshPayload();
    const timer = window.setInterval(() => void refreshPayload(), 10 * 60 * 1000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [tonConnectUI, profile]);

  useEffect(() => {
    if (!wallet || !profile || profile.walletAddress || binding) return;

    const tonProof = wallet.connectItems?.tonProof;
    if (!tonProof || !("proof" in tonProof)) {
      void tonConnectUI.disconnect();
      return;
    }
    const { proof } = tonProof;
    if (attemptedProof.current === proof.signature) return;
    attemptedProof.current = proof.signature;

    async function bindWallet() {
      setBinding(true);
      setError(undefined);
      try {
        const response = await fetch("/api/wallet", {
          method: "POST",
          headers: authHeaders(),
          body: JSON.stringify({
            address: wallet!.account.address,
            chain: wallet!.account.chain,
            walletStateInit: wallet!.account.walletStateInit,
            proof
          })
        });
        setProfile(await readResponse<Profile>(response));
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : "Не удалось привязать кошелёк");
      } finally {
        setBinding(false);
      }
    }

    void bindWallet();
  }, [wallet, profile, binding, tonConnectUI]);

  const displayName = useMemo(() => {
    if (profile?.username) return `@${profile.username}`;
    return profile?.firstName ?? "Участник";
  }, [profile]);

  if (path === "/terms") return <LegalPage kind="terms" />;
  if (path === "/privacy") return <LegalPage kind="privacy" />;

  return (
    <main className="shell">
      <div className="ambient ambient-one" />
      <div className="ambient ambient-two" />

      <header className="topbar">
        <div className="brand-mark">NT</div>
        <div>
          <p className="brand">NFT TRIP</p>
          <p className="network">TON · TEST MODE</p>
        </div>
        <span className="status-dot" aria-label="Сервис работает" />
      </header>

      <section className="hero">
        <p className="eyebrow">ПРОФИЛЬ УЧАСТНИКА</p>
        <h1>
          Твой путь
          <br />
          начинается здесь.
        </h1>
        <p className="intro">
          Один Telegram-аккаунт. Один TON-кошелёк. Приватные ключи остаются только у
          тебя.
        </p>
      </section>

      <section className="profile-card">
        {loading ? (
          <div className="loading">
            <span />
            Загружаем профиль
          </div>
        ) : error && !profile ? (
          <div className="notice notice-error">
            <p>{error}</p>
            <span>Открой приложение кнопкой внутри бота NFT TRIP.</span>
          </div>
        ) : (
          <>
            <div className="identity">
              <div className="avatar">{profile?.firstName.slice(0, 1).toUpperCase()}</div>
              <div>
                <p className="identity-label">TELEGRAM</p>
                <h2>{displayName}</h2>
              </div>
              <div
                className={`verified ${profile?.subscriptionVerified ? "verified-on" : ""}`}
              >
                {profile?.subscriptionVerified ? "Канал ✓" : "Канал"}
              </div>
            </div>

            <div className="divider" />

            <div className="wallet-row">
              <div>
                <p className="identity-label">TON-КОШЕЛЁК</p>
                <p className="wallet-value">
                  {profile?.walletAddress
                    ? shortAddress(profile.walletAddress)
                    : "Ещё не подключён"}
                </p>
              </div>
              {profile?.walletAddress ? (
                <span className="linked">ПРИВЯЗАН</span>
              ) : (
                <TonConnectButton />
              )}
            </div>

            {binding && <p className="binding">Сохраняем адрес кошелька…</p>}
            {error && profile && <p className="inline-error">{error}</p>}
          </>
        )}
      </section>

      <section className="roadmap">
        <div className="roadmap-heading">
          <p className="eyebrow">ПЕРВЫЙ ЭТАП</p>
          <span>01 / 03</span>
        </div>
        <div className={`step ${profile?.subscriptionVerified ? "step-done" : "step-active"}`}>
          <span>01</span>
          <div>
            <strong>Telegram-профиль</strong>
            <p>
              {profile?.subscriptionVerified
                ? "Подписка на канал подтверждена"
                : "Подпишись на канал и нажми «Проверить подписку» в боте"}
            </p>
          </div>
        </div>
        <div className={`step ${profile?.walletAddress ? "step-done" : "step-active"}`}>
          <span>02</span>
          <div>
            <strong>TON Connect</strong>
            <p>Без передачи ключей и seed-фразы</p>
          </div>
        </div>
        <div className="step">
          <span>03</span>
          <div>
            <strong>Тестовая NFT</strong>
            <p>Следующий этап разработки</p>
          </div>
        </div>
      </section>

      <footer>
        <a href="/privacy">Конфиденциальность</a>
        <span>·</span>
        <a href="/terms">Условия</a>
      </footer>
    </main>
  );
}
