import { useEffect, useRef, useState } from 'react';
import { Check, Clock, Plus, Trash2 } from 'lucide-react';
import { Moment, WeeklyScheduleResponse, getWeeklySchedule, putWeeklySchedule } from '../services/api-client';
import { getCachedWeeklySchedule, setCachedWeeklySchedule } from '../services/local-storage';
import { useHouseholdData } from '../data/HouseholdDataProvider';
import { dayLabel, formatLocalDateTime } from '../format';
import { SCHEDULE_PRESETS, SchedulePreset, applyPreset } from '../view/schedule-presets';
import BackBar from '../components/BackBar';

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const TODAY_NAME = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][new Date().getDay()];
const cardClass = 'bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs';

/** "maandag" → "Maandag" */
function capitalised(day: string): string {
  const label = dayLabel(day);
  return label.charAt(0).toUpperCase() + label.slice(1);
}

/**
 * Household weekly schedule from the prototype: the automatic-planning switch, presets and 0–N moments per day,
 * each change saved at once for the whole household (spec 002 US2, spec 007 US4)
 */
export default function SchedulePage() {
  const { reload } = useHouseholdData();
  const cached = getCachedWeeklySchedule();
  const [moments, setMoments] = useState<Moment[]>(cached?.moments ?? []);
  const [autoPlanningEnabled, setAutoPlanningEnabled] = useState(cached?.autoPlanningEnabled ?? true);
  const [lastModifiedAt, setLastModifiedAt] = useState<string | undefined>(cached?.lastModifiedAt);
  const [nextMoment, setNextMoment] = useState<string | null>(null);
  const [addingDay, setAddingDay] = useState<string | null>(null);
  const [newTime, setNewTime] = useState('07:00');
  const [message, setMessage] = useState('');
  const [presetDone, setPresetDone] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const presetTimer = useRef<ReturnType<typeof setTimeout>>();

  function apply(data: WeeklyScheduleResponse) {
    setMoments(data.moments);
    setAutoPlanningEnabled(data.autoPlanningEnabled);
    setLastModifiedAt(data.lastModifiedAt);
    setNextMoment(data.nextMoment?.localDateTime ?? null);
    setCachedWeeklySchedule({ moments: data.moments, autoPlanningEnabled: data.autoPlanningEnabled, lastModifiedAt: data.lastModifiedAt });
  }

  useEffect(() => {
    getWeeklySchedule()
      .then((res) => {
        if (res.success && res.data) apply(res.data);
      })
      .catch(() => setMessage('Weekschema ophalen mislukt. Ben je online?'));
    return () => clearTimeout(presetTimer.current);
  }, []);

  /** Save the whole schedule; true when it was saved. A 409 shows the other member's version (spec 002) */
  async function save(nextMoments: Moment[], nextAutoPlanning: boolean): Promise<boolean> {
    setSaving(true);
    try {
      const res = await putWeeklySchedule(nextMoments, nextAutoPlanning, lastModifiedAt);
      if (res.success && res.data) {
        apply(res.data);
        setMessage('');
        reload();
        return true;
      }
      if (res.data) {
        apply(res.data);
        setMessage('Iemand anders heeft het schema net aangepast. Dit is de nieuwste versie; doe je wijziging opnieuw.');
      } else {
        setMessage(res.error?.message ?? 'Opslaan mislukt.');
      }
    } catch {
      setMessage('Opslaan mislukt. Ben je online?');
    } finally {
      setSaving(false);
    }
    return false;
  }

  function addMoment(day: string) {
    setAddingDay(null);
    if (!newTime || moments.some((m) => m.day === day && m.time === newTime)) return;
    save([...moments, { day, time: newTime }], autoPlanningEnabled);
  }

  function removeMoment(moment: Moment) {
    save(
      moments.filter((m) => !(m.day === moment.day && m.time === moment.time)),
      autoPlanningEnabled
    );
  }

  async function applyPresetButton(id: SchedulePreset, label: string) {
    if (await save(applyPreset(moments, id), autoPlanningEnabled)) {
      setPresetDone(`Voorinstelling "${label}" toegepast`);
      clearTimeout(presetTimer.current);
      presetTimer.current = setTimeout(() => setPresetDone(null), 3000);
    }
  }

  return (
    <div className="max-w-md mx-auto px-4 py-5 space-y-4">
      <BackBar title="Weekschema" />

      <section className={`${cardClass} p-5 space-y-4`}>
        <div>
          <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">Weekschema</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Op deze momenten moet de auto vol zijn.</p>
        </div>

        <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
          <div>
            <span id="auto-plan-label" className="text-xs font-bold text-slate-800 dark:text-slate-200 block">
              Automatisch laadplan instellen
            </span>
            <span className="text-[0.6875rem] text-slate-400 dark:text-slate-500">Geldt voor het hele huishouden</span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={autoPlanningEnabled}
            aria-labelledby="auto-plan-label"
            disabled={saving}
            onClick={() => save(moments, !autoPlanningEnabled)}
            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 disabled:opacity-60 ${
              autoPlanningEnabled ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
            }`}
          >
            <span
              className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${autoPlanningEnabled ? 'translate-x-6' : 'translate-x-1'}`}
            />
          </button>
        </div>

        <div className="text-xs text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/60 p-3 rounded-xl flex items-center gap-2">
          <Clock className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
          <span>
            {!autoPlanningEnabled
              ? 'Automatisch plannen is uitgeschakeld.'
              : nextMoment
                ? `Volgende moment: ${formatLocalDateTime(nextMoment)}`
                : 'Geen moment in de komende 7 dagen.'}
          </span>
        </div>
        {message && (
          <p role="alert" className="text-xs text-red-600 dark:text-red-400">
            {message}
          </p>
        )}
      </section>

      <section className={`${cardClass} p-4 space-y-2`} aria-labelledby="presets-title">
        <div className="flex items-center justify-between">
          <h2 id="presets-title" className="text-xs font-semibold text-slate-700 dark:text-slate-300">
            Snelle voorinstellingen
          </h2>
          <span className="text-[0.6875rem] text-slate-400">1-klik schema</span>
        </div>
        <div className="flex flex-wrap gap-2 pt-1">
          {SCHEDULE_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              disabled={saving}
              onClick={() => applyPresetButton(preset.id, preset.label)}
              className="px-3 py-1.5 text-xs font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl text-slate-700 dark:text-slate-300 transition-colors disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-emerald-500"
            >
              {preset.label}
            </button>
          ))}
        </div>
        {presetDone && (
          <p role="status" className="text-xs text-emerald-600 dark:text-emerald-400 font-medium flex items-center gap-1 pt-1">
            <Check className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{presetDone}</span>
          </p>
        )}
      </section>

      <section className={`${cardClass} p-5 space-y-3`} aria-labelledby="days-title">
        <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
          <h2 id="days-title" className="text-sm font-bold text-slate-900 dark:text-slate-100">
            Dagen van de week
          </h2>
          <span className="text-[0.6875rem] text-slate-400">Direct opgeslagen</span>
        </div>

        <ul className="divide-y divide-slate-100 dark:divide-slate-800">
          {DAYS.map((day) => {
            const name = capitalised(day);
            const times = moments
              .filter((m) => m.day === day)
              .map((m) => m.time)
              .sort();
            const adding = addingDay === day;
            return (
              <li key={day} className="py-3.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-xs text-slate-800 dark:text-slate-200">{name}</span>
                    {day === TODAY_NAME && (
                      <span className="text-[0.625rem] font-bold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/60 px-2 py-0.5 rounded-md">
                        Vandaag
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => {
                      setAddingDay(adding ? null : day);
                      setNewTime('07:00');
                    }}
                    aria-label={`Tijd toevoegen op ${dayLabel(day)}`}
                    className="p-1 text-slate-500 hover:text-emerald-600 dark:hover:text-emerald-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors flex items-center gap-1 text-xs font-medium disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-emerald-500"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Tijd toevoegen</span>
                  </button>
                </div>

                {adding && (
                  <div className="mt-2.5 p-3 bg-slate-50 dark:bg-slate-800/80 rounded-xl flex flex-wrap items-center gap-2">
                    <input
                      type="time"
                      value={newTime}
                      onChange={(e) => setNewTime(e.target.value)}
                      aria-label={`Nieuwe tijd op ${dayLabel(day)}`}
                      className="px-2 py-1 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-emerald-500"
                    />
                    <button
                      type="button"
                      onClick={() => addMoment(day)}
                      className="px-3 py-1 bg-emerald-600 text-white rounded-lg text-xs font-semibold hover:bg-emerald-500 focus-visible:ring-2 focus-visible:ring-emerald-400"
                    >
                      Toevoegen
                    </button>
                    <button
                      type="button"
                      onClick={() => setAddingDay(null)}
                      className="px-2 py-1 text-slate-500 hover:text-slate-700 dark:hover:text-slate-300 text-xs rounded-lg focus-visible:ring-2 focus-visible:ring-emerald-500"
                    >
                      Annuleren
                    </button>
                  </div>
                )}

                <div className="mt-2 flex flex-wrap items-center gap-2">
                  {times.length === 0 ? (
                    <span className="text-xs text-slate-400 italic">Geen</span>
                  ) : (
                    times.map((time) => (
                      <span
                        key={time}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200/60 dark:border-slate-700 text-xs font-medium text-slate-800 dark:text-slate-200"
                      >
                        <Clock className="w-3 h-3 text-slate-400" aria-hidden="true" />
                        <span>{time}</span>
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => removeMoment({ day, time })}
                          aria-label={`${time} verwijderen op ${dayLabel(day)}`}
                          className="p-0.5 text-slate-400 hover:text-red-500 rounded transition-colors ml-0.5 disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-emerald-500"
                        >
                          <Trash2 className="w-3 h-3" aria-hidden="true" />
                        </button>
                      </span>
                    ))
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
