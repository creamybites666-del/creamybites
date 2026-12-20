import { Pause, Play } from "lucide-react";

export default function SpinButton({ playing, toggle }) {
  const Icon = playing ? Pause : Play;
  const label = playing ? "Pause rotation" : "Start rotation";
  return (
    <button
      type="button"
      className="spin-control interactive"
      aria-label={label}
      title={label}
      onClick={toggle}
    >
      <Icon aria-hidden="true" size={18} fill="currentColor" />
    </button>
  );
}
