// Profile page: "Email me new matches every morning" (on/off and the hour). Sent automatically.
import { useEffect, useState } from "react";
import { fetchDigest, saveDigest, type DigestSettings } from "../api";

const HOURS = Array.from({ length: 24 }, (_, h) => h);
const hourLabel = (h: number) => `${h % 12 === 0 ? 12 : h % 12}:00 ${h < 12 ? "AM" : "PM"}`;
const myTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "America/Los_Angeles";

export function DailyEmail() {
  const [s, setS] = useState<DigestSettings | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    fetchDigest().then(setS).catch(() => setS(null));
  }, []);
  if (!s) return null;

  async function change(next: { enabled: boolean; hour: number }) {
    setMsg(null);
    try {
      // Your browser's time zone, so "8:00 AM" means your 8 AM.
      setS(await saveDigest({ ...next, timeZone: myTimeZone() }));
    } catch (err) {
      setMsg({ ok: false, text: (err as Error).message });
    }
  }
  return (
    <section className="daily-email" aria-labelledby="daily-email-title">
      <h2 id="daily-email-title">Daily email</h2>
      {!s.available ? (
        <p className="muted">Email isn't set up on this server yet, so this is off.</p>
      ) : (
        <>
          <label className="toggle-row">
            <input type="checkbox" checked={s.enabled} onChange={(e) => change({ enabled: e.target.checked, hour: s.hour })} />
            <span>Email me new strong and good matches every morning</span>
          </label>
          <div className="daily-email-row">
            <label>
              <span className="muted">Send at</span>{" "}
              <select className="select" value={s.hour} disabled={!s.enabled} onChange={(e) => change({ enabled: s.enabled, hour: Number(e.target.value) })}>
                {HOURS.map((h) => <option key={h} value={h}>{hourLabel(h)}</option>)}
              </select>
            </label>
            <span className="muted small">{s.timeZone.replace(/_/g, " ")} · to {s.to}</span>
          </div>
          <p className="muted small">Only jobs posted since the last email, using your Jobs filters and resume. Nothing is sent on days with nothing new, and jobs you applied to are left out.</p>
        </>
      )}
      {msg && <div className={msg.ok ? "result ok" : "error"} role="status">{msg.text}</div>}
    </section>
  );
}
