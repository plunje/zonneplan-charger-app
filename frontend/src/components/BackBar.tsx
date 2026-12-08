import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';

/** "Terug naar hoofdscherm" with the page name on the right, as on every sub-screen of the prototype */
export default function BackBar({ title }: { title: string }) {
  return (
    <div className="flex items-center justify-between">
      <Link
        to="/"
        className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white py-1 px-2 -ml-2 rounded-lg hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors focus-visible:ring-2 focus-visible:ring-emerald-500"
      >
        <ArrowLeft className="w-4 h-4" aria-hidden="true" />
        <span>Terug naar hoofdscherm</span>
      </Link>
      <span className="text-xs text-slate-400">{title}</span>
    </div>
  );
}
