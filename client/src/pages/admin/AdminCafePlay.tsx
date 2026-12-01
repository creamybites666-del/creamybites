import { useEffect, useState } from 'react';
import { Copy, ExternalLink, MonitorSmartphone, Trash2, Wifi } from 'lucide-react';
import { ErrorState, Skeleton } from '../../components/States';
import { invalidate, useApi } from '../../hooks/useApi';
import { api } from '../../services/api';
import { formatDateTime } from '../../utils/format';
import { AdminPage, Field, Notice, StatusPill, Toggle, useAction } from './adminKit';

interface PlayNetwork {
  id: string;
  value: string;
  family: 'ipv4' | 'ipv6';
  source: 'beacon' | 'manual';
  label: string;
  lastSeenAt: string;
  active: boolean;
}

interface PlayAdmin {
  cafeOnly: boolean;
  wifiEnabled: boolean;
  qrEnabled: boolean;
  wifiName: string;
  passMinutes: number;
  networkTtlMinutes: number;
  networks: PlayNetwork[];
  counter: { linked: boolean; linkedAt: string | null; lastSeenAt: string | null };
  you: { network: { value: string; family: string } | null; recognised: boolean };
}

const ONLINE_MS = 3 * 60_000;

export default function AdminCafePlay() {
  const { data, error, loading, reload } = useApi<{ play: PlayAdmin }>('/api/admin/play', { staleMs: 0 });
  const [play, setPlay] = useState<PlayAdmin | null>(null);
  const save = useAction();
  const settings = useAction();
  const counter = useAction();
  const [counterUrl, setCounterUrl] = useState<string | null>(null);
  const [wifiName, setWifiName] = useState('');
  const [passHours, setPassHours] = useState('3');
  const [ttl, setTtl] = useState('60');

  useEffect(() => {
    if (!data) return;
    setPlay(data.play);
    setWifiName(data.play.wifiName);
    setPassHours(String(Math.round((data.play.passMinutes / 60) * 100) / 100));
    setTtl(String(data.play.networkTtlMinutes));
  }, [data]);

  // Keep "counter online" and the network list fresh while this page is open.
  useEffect(() => {
    const t = window.setInterval(() => void reload(), 30_000);
    return () => window.clearInterval(t);
  }, [reload]);

  const apply = (r: { play: PlayAdmin } | undefined) => {
    if (!r) return;
    setPlay(r.play);
    invalidate('/api/play');
  };
  // Switches flip straight away and roll back if the server refuses.
  const update = (patch: Partial<PlayAdmin>, message: string) => {
    const before = play;
    setPlay((p) => (p ? { ...p, ...patch } : p));
    return save.run(() => api.put<{ play: PlayAdmin }>('/api/admin/play', patch), message).then((r) => {
      if (r) apply(r);
      else setPlay(before);
    });
  };

  if (error && !play) return <ErrorState error={error} onRetry={reload} />;
  if ((loading && !play) || !play) return <Skeleton className="h-96" />;

  const counterOnline = !!play.counter.lastSeenAt && Date.now() - new Date(play.counter.lastSeenAt).getTime() < ONLINE_MS;

  return (
    <AdminPage
      title="Café play"
      description="Choose whether games can be played anywhere, or only inside Creamy Bites. Menu, leaderboards and challenges stay open to everyone."
    >
      <section className="card flex flex-col gap-3 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-sans text-[17px] font-bold">Who can play</h2>
          <StatusPill tone={play.cafeOnly ? 'pink' : 'grey'}>{play.cafeOnly ? 'Café only' : 'Open everywhere'}</StatusPill>
        </div>
        <Toggle
          checked={play.cafeOnly}
          onChange={(v) => void update({ cafeOnly: v }, v ? 'Games now play only at the café.' : 'Games can be played anywhere again.')}
          label="Only allow play inside the café"
          description="Visitors elsewhere can still browse the menu and leaderboards, but games ask them to join the café Wi-Fi."
        />
        <Toggle
          checked={play.wifiEnabled}
          onChange={(v) => void update({ wifiEnabled: v }, v ? 'Café Wi-Fi unlocks games.' : 'Café Wi-Fi no longer unlocks games by itself.')}
          label="Café Wi-Fi unlocks games"
          description="Phones on the café Wi-Fi can play. The Wi-Fi beacon below keeps the café network registered."
        />
        <Toggle
          checked={play.qrEnabled}
          onChange={(v) => void update({ qrEnabled: v }, v ? 'Counter QR codes unlock games.' : 'Counter QR codes switched off.')}
          label="Backup: counter QR / code unlocks games"
          description="Optional. Adds a rotating QR to the beacon screen so customers on mobile data can get a time-limited Play Pass."
        />
        <Notice tone="error">{save.error}</Notice>
        <Notice tone="success">{save.success}</Notice>
      </section>

      <section className="card flex flex-col gap-3 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 font-sans text-[17px] font-bold">
            <MonitorSmartphone size={19} className="text-strawberry-ink" aria-hidden="true" /> Wi-Fi beacon (counter screen)
          </h2>
          <StatusPill tone={counterOnline ? 'green' : play.counter.linked ? 'amber' : 'grey'}>
            {counterOnline ? 'Online' : !play.counter.linked ? 'Not linked' : play.counter.lastSeenAt ? 'Offline' : 'Waiting for the beacon'}
          </StatusPill>
        </div>
        <p className="text-[14px] text-muted">
          Keep one device on the café Wi-Fi — the shop PC, a tablet or an old phone — with the beacon link open. Every 30 seconds it tells Creamy Bites
          “this is the café Wi-Fi”, so phones on the same Wi-Fi can play even when your internet provider changes the address. It also makes a nice
          “Join our Wi-Fi to play” display for the counter.
          {play.counter.lastSeenAt && <> Last check-in: {formatDateTime(play.counter.lastSeenAt)}.</>}
        </p>
        {counterUrl ? (
          <div className="flex flex-col gap-2 rounded-2xl bg-blush p-3">
            <p className="text-[13px] font-semibold text-muted-strong">Open this link on the café device while it's on the café Wi-Fi. It's shown only once — anyone with it can register a network.</p>
            <code className="break-all rounded-xl bg-white px-3 py-2 text-[12.5px]" data-testid="counter-url">
              {counterUrl}
            </code>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn btn-secondary" onClick={() => void navigator.clipboard?.writeText(counterUrl).catch(() => {})}>
                <Copy size={16} aria-hidden="true" /> Copy link
              </button>
              <a className="btn btn-secondary" href={counterUrl} target="_blank" rel="noreferrer">
                <ExternalLink size={16} aria-hidden="true" /> Open here
              </a>
            </div>
          </div>
        ) : null}
        <Notice tone="error">{counter.error}</Notice>
        <button
          type="button"
          className="btn btn-primary sm:self-start"
          disabled={counter.busy}
          onClick={() => {
            if (play.counter.linked && !window.confirm('Create a new beacon link? The current beacon screen will stop working until you open the new link on it.')) return;
            void counter.run(() => api.post<{ key: string; url: string }>('/api/admin/play/counter-key')).then((r) => {
              if (!r) return;
              setCounterUrl(r.url);
              void reload();
            });
          }}
        >
          {play.counter.linked ? 'Create a new beacon link' : 'Create beacon link'}
        </button>
      </section>

      <section className="card flex flex-col gap-3.5 p-4 sm:p-5">
        <h2 className="font-sans text-[17px] font-bold">Details</h2>
        <form
          className="grid gap-3.5 sm:grid-cols-3"
          onSubmit={(e) => {
            e.preventDefault();
            void settings
              .run(
                () =>
                  api.put<{ play: PlayAdmin }>('/api/admin/play', {
                    wifiName: wifiName.trim(),
                    passMinutes: Math.round(Number(passHours) * 60),
                    networkTtlMinutes: Math.round(Number(ttl)),
                  }),
                'Saved.',
              )
              .then(apply);
          }}
        >
          <Field label="Wi-Fi name shown to customers" hint="Optional — e.g. CREAMY BITES.">
            {(a) => <input {...a} className="field" maxLength={40} value={wifiName} onChange={(e) => setWifiName(e.target.value)} />}
          </Field>
          <Field label="Play Pass length (hours)" hint={play.qrEnabled ? 'How long a QR unlock lasts. 0.25–24.' : 'Only used when the QR backup is on.'}>
            {(a) => <input {...a} className="field" type="number" min={0.25} max={24} step={0.25} inputMode="decimal" value={passHours} onChange={(e) => setPassHours(e.target.value)} />}
          </Field>
          <Field label="Network memory (minutes)" hint="How long the café Wi-Fi stays trusted if the beacon stops checking in (e.g. the PC is switched off).">
            {(a) => <input {...a} className="field" type="number" min={5} max={1440} step={5} inputMode="numeric" value={ttl} onChange={(e) => setTtl(e.target.value)} />}
          </Field>
          <div className="flex flex-col gap-2 sm:col-span-3">
            <Notice tone="error">{settings.error}</Notice>
            <Notice tone="success">{settings.success}</Notice>
            <button type="submit" className="btn btn-primary sm:self-start" disabled={settings.busy}>
              Save details
            </button>
          </div>
        </form>
      </section>

      <section className="card flex flex-col gap-3 p-4 sm:p-5">
        <h2 className="flex items-center gap-2 font-sans text-[17px] font-bold">
          <Wifi size={19} className="text-strawberry-ink" aria-hidden="true" /> Café networks
        </h2>
        <p className="text-[14px] text-muted" data-testid="your-network">
          Your connection right now: <strong className="text-ink">{play.you.network?.value ?? 'unknown'}</strong> —{' '}
          {play.you.recognised ? <span className="font-semibold text-[#1d5e3a]">recognised as the café</span> : <span>not the café network</span>}
        </p>
        {play.networks.length === 0 ? (
          <p className="rounded-2xl bg-blush px-3.5 py-3 text-[14px] text-muted-strong">No café network yet. Open the Wi-Fi beacon on a café device, or tap the button below while you're on the café Wi-Fi.</p>
        ) : (
          <ul className="divide-y divide-soft-pink">
            {play.networks.map((n) => (
              <li key={n.id} className="flex items-center justify-between gap-3 py-2.5">
                <div className="min-w-0">
                  <p className="truncate font-mono text-[13.5px] font-semibold">{n.value}</p>
                  <p className="text-[12.5px] text-muted">
                    {n.family === 'ipv6' ? 'IPv6' : 'IPv4'} · {n.source === 'manual' ? 'added by admin' : 'from counter screen'} · seen {formatDateTime(n.lastSeenAt)}
                  </p>
                </div>
                <div className="flex flex-none items-center gap-2">
                  <StatusPill tone={n.active ? 'green' : 'grey'}>{n.active ? 'Active' : 'Expired'}</StatusPill>
                  <button
                    type="button"
                    className="btn btn-ghost min-h-11 px-2.5 text-[#8a1c13]"
                    aria-label={`Remove network ${n.value}`}
                    disabled={save.busy}
                    onClick={() => void save.run(() => api.delete<{ play: PlayAdmin }>(`/api/admin/play/networks/${n.id}`), 'Network removed.').then(apply)}
                  >
                    <Trash2 size={17} aria-hidden="true" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
        <button
          type="button"
          className="btn btn-secondary sm:self-start"
          disabled={save.busy}
          onClick={() => void save.run(() => api.post<{ play: PlayAdmin }>('/api/admin/play/networks/trust-current'), 'This network is now trusted as the café.').then(apply)}
        >
          Trust the network I'm on now
        </button>
        <p className="text-[12.5px] text-muted">Only do this while connected to the café Wi-Fi. Networks you add stay trusted until you remove them — handy if your internet has a fixed address; otherwise use the beacon.</p>
      </section>
    </AdminPage>
  );
}
