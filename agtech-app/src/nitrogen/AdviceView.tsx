import { type CSSProperties, useState } from 'react';
import { asAdvice, type Plan, type Run, type Uptake } from './api';
import { change, number, percent, UPTAKE, urea, WARNINGS } from './texts';
import { Limits, note } from './ui';

export function AdviceView({ run }: { run: Run }) {
  const advice = asAdvice(run.result);
  const [loss, setLoss] = useState(5);
  if (run.warnings.includes('ADVICE_NO_RESPONSE')) return <><p>{WARNINGS.ADVICE_NO_RESPONSE}</p><Limits warnings={run.warnings} /></>;

  const choice = advice.choices.find((c) => c.yield_loss_percent === loss)!;
  const doses = [...new Set(choice.plans.map((p) => p.dose))];
  const own = (theta: Uptake) => choice.plans.find((p) => p.for_theta === theta)!;
  const weak = (dose: number) => choice.plans.find((p) => p.dose === dose)?.outcomes.find((o) => o.theta === 'rnup_low')?.leached_kg_n_ha;
  const safe = choice.any_uptake_dose;
  const [leached, least] = [weak(safe), weak(own('rnup_low').dose)];

  return (
    <div className="space-y-4 text-[var(--text-h)]">
      <label className="block space-y-2">
        <span>Какой недобор урожая в среднем за много лет вы допускаете, чтобы меньше азота ушло в воду?</span>
        <span className="flex items-center gap-4 max-w-lg">
          <input type="range" min={1} max={10} value={loss} onChange={(e) => setLoss(Number(e.target.value))}
            aria-valuetext={`${loss} %, дозы ${doses.join(', ')} кг/га`} style={{ '--fill': `${((loss - 1) / 9) * 100}%` } as CSSProperties} />
          <strong className="text-xl whitespace-nowrap">{percent(loss)}</strong>
        </span>
      </label>
      <p className={note}>Это в среднем. В отдельный год недобор может быть больше.</p>
      <p>Доза зависит от того, сколько азота усвоит ячмень. Для поля это заранее неизвестно, поэтому сравните, чем обернётся каждая доза.</p>

      <div className="overflow-x-auto">
        <table className="w-full max-w-2xl text-sm tabular-nums">
          <caption className={`${note} text-left pb-2`}>
            В ячейках: недобор урожая и вымывание азота, кг/га. Выделено, для какого усвоения доза подобрана, шаг доз 5 кг/га.
          </caption>
          <thead className="text-right">
            <tr><th scope="col" rowSpan={2} className="text-left p-1 sm:p-2">Азот, кг/га</th><th scope="colgroup" colSpan={3} className="p-1 sm:p-2">Если усвоение азота</th></tr>
            <tr>{choice.plans[0].outcomes.map((o) => <th key={o.theta} scope="col" className="p-1 sm:p-2">{UPTAKE[o.theta]}</th>)}</tr>
          </thead>
          <tbody>
            {doses.map((dose) => {
              const plan = choice.plans.find((p) => p.dose === dose)!;
              return (
                <tr key={dose} className="border-t border-[var(--border)] text-right">
                  <th scope="row" className="text-left p-1 sm:p-2">
                    <span className="text-lg">{number(dose)}</span>
                    <span className={`${note} block font-normal`}>{number(urea(dose))}&nbsp;кг карбамида, {number(plan.cost_byn_ha)}&nbsp;BYN</span>
                  </th>
                  {plan.outcomes.map((o) => (
                    <td key={o.theta} className={`p-1 sm:p-2 ${own(o.theta).dose === dose ? 'bg-emerald-100 dark:bg-emerald-950 font-bold' : ''}`}>
                      {percent(o.yield_loss_percent)}
                      {own(o.theta).dose === dose && <span className="sr-only">, доза подобрана для этого усвоения</span>}
                      <span className="block font-normal">{number(o.leached_kg_n_ha, 1)}&nbsp;кг</span>
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <p>
        Доза {number(safe)} кг/га держит недобор около {percent(loss)} или меньше при любом усвоении.
        {leached !== undefined && least !== undefined && leached !== least &&
          ` Но если усвоение слабое, вымывание составит ${number(leached, 1)} кг/га вместо ${number(least, 1)}.`}
      </p>
      {choice.least_leaching_reached && <p>В выделенных случаях больший недобор воде почти не поможет: вымывание снизится не больше чем на 1 кг/га.</p>}
      <details>
        <summary className="cursor-pointer">Почему такие дозы</summary>
        <ul className="list-disc pl-5 mt-2 space-y-1 text-sm">{choice.plans.map((plan) => <li key={plan.for_theta}><Reason plan={plan} /></li>)}</ul>
        <p className={`${note} mt-2`}>
          Дозу задаёт урожай, а он в модели почти не зависит от осадков и совсем не зависит от цен. Осадки меняют вымывание, цены – затраты.
        </p>
      </details>
      <p className={note}>
        Это расчёт модели, а не рекомендация. Предшественник, запас азота в почве, полегание и качество зерна не учтены. Доза – сумма азота за сезон,
        в расчёте она внесена при посеве; как разделить её на приёмы, модель не подсказывает. В карбамиде 46&nbsp;% азота.
      </p>
      <Limits warnings={run.warnings} />
    </div>
  );
}

const Reason = ({ plan: { for_theta: theta, dose, less, more } }: { plan: Plan }) => (
  <>
    <strong>{number(dose)} кг/га, усвоение {UPTAKE[theta]}.</strong>{' '}
    {less && `При ${number(less.dose)} кг недобор был бы ${percent(less.yield_loss_percent, 1)}. `}
    {more
      ? `Следующие 5 кг: урожай ${change(more.d_yield_kg_ha)} кг/га, затраты ${change(more.d_cost_byn_ha)} BYN/га, вымывание ${change(more.d_leached_kg_n_ha, 1)} кг/га.`
      : `Больше ${number(dose)} кг расчёт не проверяет.`}
  </>
);
