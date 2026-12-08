import { useEffect, useState } from 'react';
import { Download, PlusSquare, Share, Sparkles } from 'lucide-react';
import { cardClass, secondaryButtonClass } from './settings/styles';

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

/**
 * "App op je beginscherm zetten" from the prototype, shared by settings and first start (spec 007 US5, US6).
 * Android also gets a real install button when the browser offers one; iOS Safari has no such event.
 */
export default function InstallSteps() {
  const [prompt, setPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);

  useEffect(() => {
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setPrompt(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => setInstalled(true);
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  async function install() {
    if (!prompt) return;
    await prompt.prompt();
    if ((await prompt.userChoice).outcome === 'accepted') setInstalled(true);
    setPrompt(null);
  }

  return (
    <section className={`${cardClass} space-y-4`} aria-labelledby="install-title">
      <div>
        <h2 id="install-title" className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
          <span>App op je beginscherm zetten</span>
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-snug">
          Pushmeldingen werken alleen wanneer de app is toegevoegd aan het beginscherm van je telefoon.
        </p>
      </div>

      {installed && <p className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">App geïnstalleerd. Open hem voortaan vanaf je beginscherm.</p>}
      {prompt && !installed && (
        <button type="button" onClick={install} className={secondaryButtonClass}>
          <Download className="w-3.5 h-3.5" aria-hidden="true" />
          <span>App installeren</span>
        </button>
      )}

      <div className="p-3.5 bg-slate-50 dark:bg-slate-800/60 rounded-xl space-y-2">
        <h3 className="text-xs font-bold text-slate-800 dark:text-slate-200">iPhone (Safari)</h3>
        <ol className="text-xs text-slate-600 dark:text-slate-300 space-y-1.5 list-decimal list-inside leading-relaxed">
          <li>
            Tik onderin Safari op de <strong className="text-slate-800 dark:text-slate-100">Deel-knop</strong>{' '}
            <Share className="w-3 h-3 inline text-slate-500" aria-hidden="true" />
          </li>
          <li>
            Scroll iets omlaag en kies <strong className="text-slate-800 dark:text-slate-100">Zet op beginscherm</strong>{' '}
            <PlusSquare className="w-3 h-3 inline text-slate-500" aria-hidden="true" />
          </li>
          <li>
            Tik rechtsboven op <strong className="text-slate-800 dark:text-slate-100">Voeg toe</strong>
          </li>
          <li>Open de app voortaan direct vanaf je beginscherm.</li>
        </ol>
      </div>

      <div className="p-3.5 bg-slate-50 dark:bg-slate-800/60 rounded-xl space-y-2">
        <h3 className="text-xs font-bold text-slate-800 dark:text-slate-200">Android (Chrome)</h3>
        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
          Tik op het menu met de drie puntjes rechtsboven in Chrome en kies <strong className="text-slate-800 dark:text-slate-100">App installeren</strong> of{' '}
          <strong className="text-slate-800 dark:text-slate-100">Toevoegen aan startscherm</strong>.
        </p>
      </div>

      <p className="p-3 bg-emerald-50/70 dark:bg-emerald-950/30 rounded-xl border border-emerald-200/60 dark:border-emerald-900/40 text-[0.6875rem] text-emerald-800 dark:text-emerald-300">
        Op de iPhone is iOS 16.4 of nieuwer nodig voor pushmeldingen.
      </p>
    </section>
  );
}
