import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useEffect } from 'react';
import { api, NitrogenError, type Run } from './api';
import { number, STATUS, WARNINGS } from './texts';

export const card = 'p-4 sm:p-6 bg-white dark:bg-slate-900 rounded-2xl shadow-[var(--shadow)] border border-[var(--border)] text-left text-[var(--text-h)] space-y-4';
export const title = 'text-xl font-bold text-[var(--text-h)]';
export const input = 'w-full p-2 bg-white dark:bg-slate-800 border border-[var(--border)] rounded text-sm text-[var(--text-h)]';
const button = 'px-4 py-2 rounded-lg font-medium text-sm disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]';
export const primary = `${button} bg-emerald-700 hover:bg-emerald-800 text-white`;
export const secondary = `${button} border border-slate-400 text-[var(--text-h)]`;
export const note = 'text-sm text-[var(--text)]';

export const Problem = ({ children }: { children: ReactNode }) => <p role="alert" className="text-sm text-red-700 dark:text-red-400">{children}</p>;

export const Limits = ({ warnings }: { warnings: string[] }) => (
  <details className={note}>
    <summary className="cursor-pointer">Ограничения этого расчёта</summary>
    <ul className="list-disc pl-5 mt-2 space-y-1">{warnings.map((code) => <li key={code}>{WARNINGS[code] ?? code}</li>)}</ul>
  </details>
);

const isGoing = (run: Run | undefined) => run === undefined || run.status === 'queued' || run.status === 'running';

/** Ждёт расчёт и показывает его ход. Готовый результат берётся из истории AgroTech. */
export function RunView({ id, onRestart, children }: { id: string; onRestart?: () => void; children: (run: Run) => ReactNode }) {
  const client = useQueryClient();
  const { data: run, error, failureReason } = useQuery({
    queryKey: ['nitrogen-run', id],
    queryFn: () => api.run(id),
    refetchInterval: ({ state }) => (isGoing(state.data) ? 1000 : false),
    retry: 2,
  });
  const stop = useMutation({ mutationFn: () => api.stop(id), onSuccess: (stopped) => client.setQueryData(['nitrogen-run', id], stopped) });
  const status = run?.status;
  useEffect(() => {
    void client.invalidateQueries({ queryKey: ['nitrogen-history'] }); // в истории тот же расчёт
  }, [client, status]);
  const missing = error instanceof NitrogenError && error.code === 'UNAVAILABLE' ? null : error;

  if (run?.status === 'done') return children(run);
  if (missing && run === undefined) return <Problem>{missing.message}</Problem>;
  if (!isGoing(run)) {
    return (
      <div className="space-y-3">
        <p role="status" className={note}>Расчёт {STATUS[run!.status] ?? run!.status}.</p>
        {run!.status === 'failed' && <p className={note}>Причина: {run!.error || 'неизвестна'}</p>}
        {onRestart && <button type="button" className={secondary} onClick={onRestart}>Запросить снова</button>}
      </div>
    );
  }
  const { evaluated, total } = run?.progress ?? { evaluated: 0, total: 1 };
  return (
    <div className="space-y-3">
      <p role="status" className={note}>
        {failureReason ? `${failureReason.message.replace(/\.?$/, '.')} Жду связи.` : run?.status === 'queued' ? 'Жду очереди…' : 'Считаю…'}
      </p>
      <progress className="w-full h-2" value={evaluated} max={total} aria-label="Готовность расчёта" />
      <div className="flex items-center gap-4">
        <span className={note} aria-hidden="true">{number((100 * evaluated) / total)}&nbsp;%</span>
        <button type="button" className={secondary} disabled={stop.isPending} onClick={() => stop.mutate()}>Остановить</button>
      </div>
      {stop.error && <Problem>{stop.error.message}</Problem>}
    </div>
  );
}
