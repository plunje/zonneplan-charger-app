import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, ChevronRight, X } from 'lucide-react';
import { isPushSupported, onForegroundMessage } from '../services/push-registration';
import { deepLinkPath } from '../deep-link';
import { toLocalTime } from '../format';

interface Toast {
  title: string;
  body: string;
  link?: string;
  time: string;
}

const AUTO_CLOSE_MS = 8000;

/** A push that arrives while the app is open, as the prototype's toast; tap opens its screen (spec 007 FR-025) */
export default function NotificationToast() {
  const navigate = useNavigate();
  const [toast, setToast] = useState<Toast | null>(null);

  useEffect(() => {
    if (!isPushSupported()) return;
    // In the background the system notification is the message; a toast would still be there on return
    return onForegroundMessage((title, body, link) => {
      if (document.visibilityState === 'visible') setToast({ title, body, link, time: toLocalTime(new Date()) });
    });
  }, []);

  // The notification itself was tapped: its message is read, so the toast for it goes too
  useEffect(() => {
    const listener = (event: MessageEvent) => {
      if (event.data?.type === 'navigate') setToast(null);
    };
    navigator.serviceWorker?.addEventListener('message', listener);
    return () => navigator.serviceWorker?.removeEventListener('message', listener);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), AUTO_CLOSE_MS);
    return () => clearTimeout(timer);
  }, [toast]);

  if (!toast) return null;

  function open() {
    if (toast?.link) navigate(deepLinkPath(toast.link));
    setToast(null);
  }

  return (
    <div className="fixed top-3 inset-x-0 z-50 flex justify-center px-4 pointer-events-none animate-toast-in">
      <div
        role="status"
        className="w-full max-w-md bg-slate-900 dark:bg-slate-800 text-white rounded-xl shadow-xl border border-slate-700/60 p-3 pointer-events-auto flex items-start gap-3"
      >
        <div className="w-8 h-8 rounded-lg bg-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0 mt-0.5">
          <Bell className="w-4 h-4" aria-hidden="true" />
        </div>

        <button type="button" onClick={open} className="flex-1 min-w-0 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 rounded-md group">
          <div className="flex items-center justify-between text-xs text-slate-400 mb-0.5">
            <span className="font-medium text-slate-300">Laadplanner</span>
            <span>{toast.time}</span>
          </div>
          <div className="text-sm font-semibold text-white group-hover:text-emerald-300 transition-colors break-words">{toast.title}</div>
          <p className="text-xs text-slate-300 mt-0.5 leading-snug break-words">{toast.body}</p>
          {toast.link && (
            <div className="flex items-center gap-1 text-[0.6875rem] text-emerald-400 font-medium mt-1.5">
              <span>Tik om te openen</span>
              <ChevronRight className="w-3 h-3" aria-hidden="true" />
            </div>
          )}
        </button>

        <button
          type="button"
          onClick={() => setToast(null)}
          aria-label="Melding sluiten"
          className="p-1 text-slate-400 hover:text-white rounded-lg hover:bg-slate-700/50 transition-colors shrink-0 focus-visible:ring-2 focus-visible:ring-emerald-400"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
