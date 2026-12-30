import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { AdviceView } from './AdviceView';
import { api, type ListedRun, type Place, SPRING_BARLEY } from './api';
import { FieldPicker } from './FieldPicker';
import { PointPicker } from './PointPicker';
import { SeasonView } from './SeasonView';
import { useNitrogenStatus } from './status';
import { placeName, runName, STATUS } from './texts';
import { card, input, note, primary, Problem, RunView, title } from './ui';

const YEARS = { first_year: 1990, last_year: 2025 }; // пока сервис не сообщил свои
const CROPS: Record<string, string> = { [SPRING_BARLEY]: 'Яровой ячмень', winter_barley: 'Озимый ячмень', other: 'Другая культура' };

interface PageProps {
  /** Культура из формы подбора удобрения; «Barley» там не различает яровой и озимый. */
  crop: string | null;
  field: Place;
  onField: (field: Place) => void;
}

export function NitrogenPage({ crop: chosen, field, onField }: PageProps) {
  const [crop, setCrop] = useState(SPRING_BARLEY);
  const [seen, setSeen] = useState(chosen);
  if (chosen !== seen) { // для ячменя доза есть, другие культуры из формы эту вкладку не закрывают
    setSeen(chosen);
    if (chosen === 'Barley') setCrop(SPRING_BARLEY);
  }
  const status = useNitrogenStatus();
  const state = status.data?.state;
  const limits = status.data?.state === 'ready' ? status.data.limits : undefined;

  if (state === 'disabled') {
    return <section className={card}><h2 className={title}>Доза азота</h2><p>Расчёт дозы азота не подключён. Подбор удобрения работает как обычно.</p></section>;
  }
  return (
    <div className="space-y-6">
      {(state === 'unavailable' || status.error) && (
        <div className={card}>
          <Problem>{status.error?.message ?? 'Сервис расчёта дозы не отвечает.'} Новые расчёты недоступны, готовые открываются из истории.</Problem>
        </div>
      )}
      <section className={card} aria-labelledby="nitrogen-title">
        <h2 id="nitrogen-title" className={title}>Доза азота</h2>
        <label className={`${note} block max-w-xs`}>
          Культура
          <select className={input} value={crop} onChange={(e) => setCrop(e.target.value)}>
            {Object.entries(CROPS).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
          </select>
        </label>
        {crop === SPRING_BARLEY ? (
          limits?.points ? <PointPicker points={limits.points} field={field} onPick={onField} /> : <FieldPicker field={field} onPick={onField} />
        ) : (
          <p>Доза рассчитывается только для ярового ячменя: модель роста настроена на его опытах в Беларуси. Для других культур расчёта нет.</p>
        )}
        <p className={note}>Доза считается отдельной моделью роста и не использует подбор удобрения с соседней вкладки.</p>
      </section>
      {crop === SPRING_BARLEY && (
        <>
          <Advice key={`advice-${field.id}`} field={field} ready={state === 'ready'} prepared={!!limits?.points} />
          <Season key={`season-${field.id}`} field={field} ready={state === 'ready'} limits={{ ...(limits ?? YEARS), ...(field.first_year && { first_year: field.first_year }) }} />
        </>
      )}
      <History />
    </div>
  );
}

function useStart(start: () => ReturnType<typeof api.advice>) {
  const client = useQueryClient();
  return useMutation({ mutationFn: start, onSuccess: () => client.invalidateQueries({ queryKey: ['nitrogen-history'] }) });
}

function Advice({ field, ready, prepared }: { field: Place; ready: boolean; prepared: boolean }) {
  const start = useStart(() => api.advice(field.id));
  return (
    <section className={card} aria-labelledby="advice-title">
      <h3 id="advice-title" className={title}>Сколько внести</h3>
      {start.data ? (
        <RunView key={start.data.id} id={start.data.id} onRestart={() => start.mutate()}>{(run) => <AdviceView run={run} />}</RunView>
      ) : (
        <button type="button" className={primary} disabled={!ready || start.isPending} onClick={() => start.mutate()}>
          {prepared || field.id === 'reference' ? 'Рассчитать' : 'Рассчитать (несколько минут)'}
        </button>
      )}
      {start.error && <Problem>{start.error.message}</Problem>}
    </section>
  );
}

interface SeasonProps {
  field: Place;
  ready: boolean;
  limits: typeof YEARS;
}

function Season({ field, ready, limits: { first_year: first, last_year: last } }: SeasonProps) {
  const [year, setYear] = useState(2017);
  const start = useStart(() => api.season(field.id, year));
  return (
    <section className={card} aria-labelledby="season-title">
      <h3 id="season-title" className={title}>Прошлый сезон по шагам</h3>
      <p>Что было бы известно о вымывании азота по ходу сезона, если бы год только начинался.</p>
      <div className="flex items-end gap-3">
        <label className={note}>
          Год
          <select className={input} value={year} onChange={(e) => { setYear(Number(e.target.value)); start.reset(); }}>
            {Array.from({ length: last - first + 1 }, (_, i) => last - i).map((y) => <option key={y}>{y}</option>)}
          </select>
        </label>
        {!start.data && <button type="button" className={primary} disabled={!ready || start.isPending} onClick={() => start.mutate()}>Начать</button>}
      </div>
      {start.data && <RunView key={start.data.id} id={start.data.id} onRestart={() => start.mutate()}>{(run) => <SeasonView run={run} />}</RunView>}
      {start.error && <Problem>{start.error.message}</Problem>}
    </section>
  );
}

function History() {
  const { data, error } = useQuery({ queryKey: ['nitrogen-history'], queryFn: api.history });
  const [open, setOpen] = useState<ListedRun | null>(null);
  const again = useMutation({
    mutationFn: (run: ListedRun) => (run.kind === 'advice' ? api.advice(run.place.id) : api.season(run.place.id, run.request.year!, run.request)),
    onSuccess: setOpen,
  });
  if (error && !data) return <div className={card}><Problem>История не загрузилась. {error.message}</Problem></div>;
  if (!data?.length) return null;
  return (
    <section className={card} aria-labelledby="history-title">
      <h3 id="history-title" className={title}>История расчётов</h3>
      <ul className="space-y-2 text-sm">
        {data.map((run) => (
          <li key={run.id}>
            <button type="button" className="underline text-left text-[var(--text-h)]" aria-expanded={open?.id === run.id}
              onClick={() => { again.reset(); setOpen(open?.id === run.id ? null : run); }}>
              {runName(run)}, {placeName(run.place)}
            </button>{' '}
            <span className={note}>{new Date(run.created_at).toLocaleString('ru', { dateStyle: 'short', timeStyle: 'short' })}, {STATUS[run.status] ?? run.status}</span>
          </li>
        ))}
      </ul>
      {open && (
        <div className="pt-4 border-t border-[var(--border)]">
          <RunView key={open.id} id={open.id} onRestart={() => again.mutate(open)}>{(run) => (run.kind === 'advice' ? <AdviceView run={run} /> : <SeasonView run={run} />)}</RunView>
          {again.error && <Problem>{again.error.message}</Problem>}
        </div>
      )}
    </section>
  );
}
