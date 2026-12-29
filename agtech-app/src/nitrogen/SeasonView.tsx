import { useState } from 'react';
import { asSeason, type Run, type SeasonResult } from './api';
import { change, day, number } from './texts';
import { Limits, note, primary, secondary } from './ui';

const COMMENTS = [
  'Пора решать о подкормке, но погода до этой даты расчётную дозу почти не меняет.',
  'Уточнение на эту дату статистически не подтверждено.',
  'К этой дате ожидаемое вымывание уточняется заметно. Дозу изменить уже нельзя, это сведения для учёта.',
];

/** Дата сдвигается вперёд по кнопке: будущее показывается только тогда, когда «наступило». */
export function SeasonView({ run }: { run: Run }) {
  const season = asSeason(run.result);
  const [date, setDate] = useState(0);
  const over = date === season.steps.length;
  const scale = 1.05 * Math.max(season.usual.high, season.leached_kg_n_ha, ...season.steps.map((s) => s.high));

  return (
    <div className="space-y-4 text-[var(--text-h)]">
      <p role="status" className="text-lg font-semibold">
        {over ? `31 марта ${season.year + 1} года, кампания закончилась` : `Сегодня ${day(season.steps[date].known_until)} ${season.year} года`}
      </p>
      <ol className="space-y-4">
        <li>
          <p className={note}>До начала сезона: как в другие годы</p>
          <Interval scale={scale} {...season.usual} />
        </li>
        {season.steps.slice(0, date + 1).map((step, i) => (
          <li key={step.known_until} className="space-y-1">
            <p>
              <strong>{day(step.known_until)}.</strong> Уже вымыто {number(step.leached_so_far, 1)} кг/га. Осадков с 1 апреля {number(step.rain_mm)} мм,{' '}
              {change(step.rain_mm - step.usual_rain_mm)} мм к обычному.
            </p>
            <Interval scale={scale} {...step} />
            <p className={note}>
              {COMMENTS[i]}
              {step.coverage !== null && ` В проверке на прошлых годах интервал накрыл итог в ${number(100 * step.coverage)} % лет.`}
            </p>
          </li>
        ))}
        {over && <Outcome season={season} />}
      </ol>
      <div className="flex gap-3">
        {!over && <button type="button" className={primary} onClick={() => setDate(date + 1)}>{date === season.steps.length - 1 ? 'К концу кампании' : 'К следующей дате'}</button>}
        {date > 0 && <button type="button" className={secondary} onClick={() => setDate(0)}>С начала сезона</button>}
      </div>
      <p className={note}>
        Ожидаемое вымывание за всю кампанию по расчёту модели: до «сегодня» погода этого года, дальше – по очереди погода 35 других лет. Полоса – 80&nbsp;%
        вариантов, черта – среднее. Доза по ходу сезона не меняется: {number(run.request.x1 ?? 0)} кг при посеве и {number(run.request.x2 ?? 0)} кг на 35-й день.
      </p>
      <Limits warnings={run.warnings} />
    </div>
  );
}

function Outcome({ season }: { season: SeasonResult }) {
  const last = season.steps[season.steps.length - 1];
  const inside = season.leached_kg_n_ha >= last.low && season.leached_kg_n_ha <= last.high;
  return (
    <li>
      <p>
        <strong>Расчётный итог года: {number(season.leached_kg_n_ha, 1)} кг/га.</strong> {inside ? 'Он попал' : 'Он не попал'} в интервал на 31 октября. Урожай{' '}
        {number(season.yield_kg_ha)} кг/га сухого зерна.
      </p>
    </li>
  );
}

function Interval({ low, high, expected, scale }: { low: number; high: number; expected: number; scale: number }) {
  const at = (value: number) => `${(100 * value) / scale}%`;
  return (
    <div className="flex items-center gap-4">
      <div className="relative h-4 flex-1 rounded bg-slate-200 dark:bg-slate-700" aria-hidden="true">
        <div className="absolute inset-y-0 rounded bg-sky-400 dark:bg-sky-700" style={{ left: at(low), width: at(high - low) }} />
        <div className="absolute -inset-y-1 w-0.5 bg-[var(--text-h)]" style={{ left: at(expected) }} />
      </div>
      <p className="w-44 text-sm tabular-nums">ожидается {number(expected, 1)}, от {number(low, 1)} до {number(high, 1)} кг/га</p>
    </div>
  );
}
