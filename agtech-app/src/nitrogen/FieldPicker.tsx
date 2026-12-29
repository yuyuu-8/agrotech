import { useMutation, useQuery } from '@tanstack/react-query';
import { type FormEvent, useEffect, useState } from 'react';
import { api, type Place, REFERENCE } from './api';
import { placeName } from './texts';
import { input, note, primary, Problem, secondary } from './ui';

const PROBLEMS: Record<string, string> = {
  NO_SOIL_DATA: 'В SoilGrids нет данных о почве в этой точке: обычно это город или вода.',
  SOIL_UNAVAILABLE: 'SoilGrids не отвечает, повторите позже.',
  WEATHER_UNAVAILABLE: 'NASA POWER не отвечает, повторите позже.',
};

export function FieldPicker({ field, onPick }: { field: Place; onPick: (field: Place) => void }) {
  const [own, setOwn] = useState(false);
  const create = useMutation({ mutationFn: api.createField });
  const id = create.data?.id;
  const { data: prepared, error } = useQuery({
    queryKey: ['nitrogen-field', id, create.submittedAt],
    queryFn: () => api.field(id!),
    enabled: id !== undefined,
    refetchInterval: ({ state }) => (state.data && state.data.status !== 'preparing' ? false : 2000),
  });
  useEffect(() => {
    if (prepared?.status === 'ready') onPick(prepared);
  }, [prepared, onPick]);
  const busy = create.isPending || (id !== undefined && (prepared === undefined || prepared.status === 'preparing'));

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const coordinate = (name: string) => Number(String(form.get(name)).replace(',', '.'));
    create.mutate({ lat: coordinate('lat'), lon: coordinate('lon'), soil: 'field', mineral_soil: form.get('mineral') === 'on' });
  }

  return (
    <div className="space-y-3">
      <p className="text-[var(--text-h)]">Считаем для: <strong>{placeName(field)}</strong></p>
      {!own ? (
        <button type="button" className={secondary} onClick={() => setOwn(true)}>Выбрать другое поле</button>
      ) : (
        <form onSubmit={submit} className="space-y-3 max-w-lg">
          <div className="grid grid-cols-2 gap-3">
            <label className={note}>Широта<input name="lat" inputMode="decimal" required pattern="\d+([.,]\d+)?" className={input} /></label>
            <label className={note}>Долгота<input name="lon" inputMode="decimal" required pattern="\d+([.,]\d+)?" className={input} /></label>
          </div>
          <label className="flex gap-2 items-baseline text-sm text-[var(--text-h)]"><input name="mineral" type="checkbox" required />Это пашня на минеральной почве, не торфяник</label>
          <div className="flex gap-3">
            <button type="submit" className={primary} disabled={busy}>{busy ? 'Загружаю погоду и почву…' : 'Взять это поле'}</button>
            <button type="button" className={secondary} onClick={() => { create.reset(); setOwn(false); onPick(REFERENCE); }}>Вернуться к опорному</button>
          </div>
          {prepared?.status === 'failed' && <Problem>{PROBLEMS[prepared.error?.split(':')[0] ?? ''] ?? 'Не удалось подготовить поле.'}</Problem>}
          {(create.error ?? error) && <Problem>{(create.error ?? error)!.message}</Problem>}
        </form>
      )}
    </div>
  );
}
