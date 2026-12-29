import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { AdviceView } from './AdviceView';
import { api, type ListedRun, type Place, REFERENCE, SPRING_BARLEY } from './api';
import { FieldPicker } from './FieldPicker';
import { SeasonView } from './SeasonView';
import { placeName, runName, STATUS } from './texts';
import { card, input, note, primary, Problem, RunView, title } from './ui';

const YEARS = { first_year: 1990, last_year: 2025 }; // пока сервис не сообщил свои
const CROPS: Record<string, string> = { [SPRING_BARLEY]: 'Яровой ячмень', winter_barley: 'Озимый ячмень', other: 'Другая культура' };

const cropFor = (chosen: string | null) => (chosen === null || chosen === 'Barley' ? SPRING_BARLEY : 'other');

/** `crop`: культура из формы подбора удобрения; «Barley» там не различает яровой и озимый. */
export function NitrogenPage({ crop: chosen }: { crop: string | null }) {
  const [crop, setCrop] = useState(cropFor(chosen));
  const [seen, setSeen] = useState(chosen);
  if (chosen !== seen) { // форма отправлена с другой культурой: меняется только она, поле и расчёты остаются
    setSeen(chosen);
    setCrop(cropFor(chosen));
  }
  const [field, setField] = useState<Place>(REFERENCE);
  const status = useQuery({ queryKey: ['nitrogen-status'], queryFn: api.status, refetchInterval: ({ state }) => (state.data?.state === 'ready' && !state.error ? false : 5000) });
  const state = status.data?.state;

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
          <FieldPicker field={field} onPick={setField} />
        ) : (
          <p>Доза рассчитывается только для ярового ячменя: модель роста настроена на его опытах в Беларуси. Для других культур расчёта нет.</p>
        )}
        <p className={note}>Доза считается отдельной моделью роста и не использует подбор удобрения с соседней вкладки.</p>
      </section>
      {crop === SPRING_BARLEY && (
        <>
          <Advice key={`advice-${field.id}`} field={field} ready={state === 'ready'} />
          <Season key={`season-${field.id}`} field={field} ready={state === 'ready'} limits={status.data?.state === 'ready' ? status.data.limits : YEARS} />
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

function Advice({ field, ready }: { field: Place; ready: boolean }) {
  const start = useStart(() => api.advice(field.id));
  return (
    <section className={card} aria-labelledby="advice-title">
      <h3 id="advice-title" className={title}>Сколько внести</h3>
      {start.data ? (
        <RunView key={start.data.id} id={start.data.id} onRestart={() => start.mutate()}>{(run) => <AdviceView run={run} />}</RunView>
      ) : (
        <button type="button" className={primary} disabled={!ready || start.isPending} onClick={() => start.mutate()}>
          {field.id === 'reference' ? 'Рассчитать' : 'Рассчитать (несколько минут)'}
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
